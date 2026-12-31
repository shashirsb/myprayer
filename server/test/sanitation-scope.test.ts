// Cleanliness and sanitation (module 12), scope beyond the lifecycle: temple isolation and role scope, jurisdiction-scoped read-only Ministry
// oversight, idempotent retries and request-key reuse, concurrent writes, overdue handling and escalation, local reporting, SN-1 … SN-12 as
// configurable policy with a production gate, module enablement, and the right-drawer pages per role. Synthetic data only; clock Sunday
// 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { sanitationRuleIds, sanitationSettings, validateSanitationParameters } from '../src/sanitation-policy.ts';
import { sanitationWorld } from './sanitation-world.ts';

const tokenOf = (cookie: string) => cookie.split('=')[1];

test('isolation and role scope: other temples, other cleaners and other roles are refused; cleaners see only their own rounds and actions', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist();
  const { round } = await x.recorded();
  // Temple B staff cannot read or act on temple A's round (the record is not disclosed).
  for (const who of [x.supervisor.b, x.inspector.b, x.cleaner.b]) assert.equal((await h.request('/v1/sanitation/round?id=' + round.id, who)).status, 403);
  assert.equal((await x.inspect(round, {}, x.inspector.b)).status, 403);
  assert.equal((await h.request('/temple/sanitation/rounds/' + round.id, x.supervisor.b)).status, 403);
  // A cleaner sees only rounds assigned to them; another cleaner of the same temple is refused with an explicit reason.
  const own = await w.ok(h.request('/v1/sanitation', x.cleaner.a), 200);
  assert.equal(own.mode, 'assigned'); assert.deepEqual(own.rounds.map((r: { id: string }) => r.id), [round.id]); assert.deepEqual(own.areas, []);
  const other = await w.ok(h.request('/v1/sanitation', x.second.a), 200);
  assert.deepEqual(other.rounds, []);
  assert.equal((await h.request('/v1/sanitation/round?id=' + round.id, x.second.a)).json().error, 'round_not_assigned');
  // Roles: cleaners cannot configure, schedule, inspect or read the report; the supervisor cannot configure areas; Ministry cannot write.
  assert.equal((await h.request('/v1/sanitation/areas', x.cleaner.a, { requestKey: w.next('area'), code: 'X1', name: 'Area', category: 'toilets', location: 'North', checklistCode: 'TOILET' })).status, 403);
  assert.equal((await h.request('/v1/sanitation/areas', x.supervisor.a, { requestKey: w.next('area'), code: 'X2', name: 'Area', category: 'toilets', location: 'North', checklistCode: 'TOILET' })).status, 403);
  assert.equal((await x.inspect(round, {}, x.cleaner.a)).status, 403);
  assert.equal((await h.request('/v1/sanitation/report', x.cleaner.a)).status, 403);
  assert.equal((await h.request('/v1/sanitation/rounds/cancel', x.ministry1, { round: round.id, category: 'other', reason: 'From the Ministry' })).status, 403);
  // Evidence photos: private to the temple's readers and the round's cleaner; never Ministry, another temple or another cleaner.
  const photoId = (await x.round(round.id)).evidence[0].id;
  assert.equal((await h.request('/temple/sanitation/evidence/' + photoId, x.supervisor.a)).status, 200);
  assert.equal((await h.request('/temple/sanitation/evidence/' + photoId, x.cleaner.a)).status, 200);
  for (const who of [x.second.a, x.supervisor.b, x.ministry1]) assert.equal((await h.request('/temple/sanitation/evidence/' + photoId, who)).status, 403);
  // Out-of-scope reads are audited as denied.
  assert.ok((await x.events()).some(e => e.action === 'sanitation.round.read' && e.outcome === 'denied'));
});

test('Ministry oversight is read only and jurisdiction scoped: counts per temple, overdue rounds and actions without names, photos or findings', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist(); await x.checklist('b');
  const bArea = await x.area('b');
  await x.once(bArea.id, { assignee: await x.pick('demo-cleaner', x.supervisor.b) }, x.supervisor.b);
  const { round } = await x.recorded();
  await w.ok(x.inspect(round, { i2: { owner: await x.pick('demo-cleaner', x.supervisor.a, 'owners'), itemNote: 'Soap dispensers empty at the basins' } }), 200);
  x.minutes(275);   // ~15:10 IST: the critical action (due 14:35) and the B round (due 11:30 + grace) are overdue and past level 1
  await h.hospitality.sanitation.sweep();
  // Sessions last four hours: sign in again.
  h.resetSessions();
  x.ministry1 = await h.signIn('demo', 'jurisdiction-reviewer@state@dist-1');
  x.ministry2 = await h.signIn('demo', 'jurisdiction-reviewer@state@dist-2');
  x.state = await h.signIn('demo', 'state-oversight-reader@state');
  x.supervisor.a = await h.signIn('demo-sanitation-supervisor', 'sanitation-supervisor@temple-a');
  const v = await w.ok(h.request('/v1/ministry/sanitation', x.ministry1), 200);
  const rowA = v.rows.find((r: { temple: { id: string } }) => r.temple.id === x.t('a'));
  const rowB = v.rows.find((r: { temple: { id: string } }) => r.temple.id === x.t('b'));
  assert.deepEqual([rowA.module, rowA.failedCritical, rowA.actionsOverdue, rowA.escalatedActions], ['active', 1, 1, 1]);
  assert.deepEqual([rowB.missed, rowB.escalatedRounds], [1, 1]);
  assert.equal(rowA.rulesMissing.length, 16);
  const temple = await w.ok(h.request('/v1/ministry/sanitation/temple?temple=' + x.t('a'), x.ministry1), 200);
  assert.equal(temple.openActions[0].owner, null, 'owner withheld (SN-11)');
  const text = JSON.stringify(temple);
  for (const secret of ['Soap dispensers', 'demo-cleaner', 'evidence']) assert.ok(!text.includes(secret), secret + ' is not disclosed to the Ministry');
  // Another district sees neither temple; temple staff cannot read the Ministry view.
  const v2 = await w.ok(h.request('/v1/ministry/sanitation', x.ministry2), 200);
  assert.ok(!v2.rows.some((r: { temple: { id: string } }) => [x.t('a'), x.t('b')].includes(r.temple.id)));
  assert.equal((await h.request('/v1/ministry/sanitation/temple?temple=' + x.t('a'), x.ministry2)).status, 403);
  assert.equal((await h.request('/v1/ministry/sanitation', x.supervisor.a)).status, 403);
  // State reader sees both; the pages render read only.
  const st = await w.ok(h.request('/v1/ministry/sanitation', x.state), 200);
  assert.ok(st.rows.some((r: { temple: { id: string } }) => r.temple.id === x.t('a')));
  const page = await h.request('/ministry/sanitation', x.state);
  assert.equal(page.status, 200); assert.match(page.text, /data-ministry-sanitation-table/); assert.doesNotMatch(page.text, /sanitation-module-propose/);
  const drawerPage = await h.request('/ministry/sanitation/temples/' + x.t('a'), x.ministry1);
  assert.equal(drawerPage.status, 200); assert.match(drawerPage.text, /withheld/);
});

test('retries are idempotent and request keys cannot be reused; concurrent writes are serialized', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist();
  const a = await x.area();
  // Same scheduling request twice: the same rounds, once.
  const body = { requestKey: w.next('sch'), area: a.id, repeat: 'daily', date: w.day(1), until: w.day(3), times: '06:00', dueMinutes: '60' };
  const first = await w.ok(h.request('/v1/sanitation/rounds', x.supervisor.a, body));
  const again = await w.ok(h.request('/v1/sanitation/rounds', x.supervisor.a, body), 200);
  assert.equal(again.replayed, true); assert.deepEqual(again.rounds.map((r: { id: string }) => r.id), first.rounds.map((r: { id: string }) => r.id));
  assert.equal((await h.request('/v1/sanitation/rounds', x.supervisor.a, { ...body, times: '07:00' })).json().error, 'request_key_reused');
  assert.equal((await h.hospitalityStore.find('sanitationRounds', { areaId: a.id })).length, 3);
  // Same record retried: replayed; the key reused with other content: refused.
  const r = await x.once(a.id, { assignee: await x.pick('demo-cleaner') });
  x.minutes(35);
  await w.ok(x.photo({ purpose: 'completion', round: r.id, item: 'i1' }, x.cleaner.a, 2));
  const submitBody = x.submitBody(r);
  await w.ok(h.request('/v1/sanitation/rounds/submit', x.cleaner.a, submitBody), 200);
  assert.equal((await w.ok(h.request('/v1/sanitation/rounds/submit', x.cleaner.a, submitBody), 200)).replayed, true);
  assert.equal((await h.request('/v1/sanitation/rounds/submit', x.cleaner.a, { ...submitBody, note: 'different' })).json().error, 'request_key_reused');
  // The same photo uploaded twice is stored once.
  const p1 = await w.ok(x.photo({ purpose: 'inspection', round: r.id, item: 'i2' }, x.inspector.a, 8));
  const p2 = await w.ok(x.photo({ purpose: 'inspection', round: r.id, item: 'i2' }, x.inspector.a, 8), 200);
  assert.equal(p1.evidence.id, p2.evidence.id);
  // Two inspectors at once: exactly one inspection is recorded; the other is told the round is no longer awaiting inspection.
  const owner = await x.pick('demo-cleaner', x.supervisor.a, 'owners');
  const [one, two] = await Promise.all([x.inspect(r, { i2: { owner, itemNote: 'Soap missing' } }), x.inspect(r, {}, x.accSupervisor)]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409]);
  const stored = (await h.hospitalityStore.get('sanitationRounds', r.id))!;
  assert.equal(stored.inspections.length, 1);
  assert.equal((await h.hospitalityStore.find('sanitationActions', { roundId: r.id })).length, one.status === 200 ? 1 : 0);
  // Concurrent scheduling of the same slot by two requests: one round.
  const [s1, s2] = await Promise.all([x.schedule(a.id, { date: w.day(5), times: '08:00' }), x.schedule(a.id, { date: w.day(5), times: '08:00' })]);
  assert.deepEqual([s1.status, s2.status].sort(), [201, 409]);
  // Concurrent completion and reassignment of an action: never both.
  if (one.status === 200) {
    const action = one.json().actions[0];
    await w.ok(x.photo({ purpose: 'corrective', action: action.id }, x.cleaner.a, 11));
    const [c1, c2] = await Promise.all([x.complete(action.id), h.request('/v1/sanitation/actions/reassign', x.supervisor.a, { action: action.id, owner: await x.pick('demo-second-cleaner', x.supervisor.a, 'owners'), reason: 'Cleaner moved to another block' })]);
    const final = (await h.hospitalityStore.get('sanitationActions', action.id))!;
    assert.ok((c1.status === 200 && final.status === 'done' && c2.status === 409) || (c2.status === 200 && final.status === 'open' && final.owner.personId === 'demo-second-cleaner' && c1.status === 409),
      `${c1.status} ${c1.text} / ${c2.status} ${c2.text}`);
  }
});

test('overdue rounds, inspections and actions escalate once per level to supervisors, then the executive officer; notifications are deduplicated and delivered', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist();
  const a = await x.area();
  const missed = await x.once(a.id, { assignee: await x.pick('demo-cleaner'), dueMinutes: '30' });   // 10:30, due 11:00 (+30 grace)
  const { round } = await x.recorded();                                                              // recorded 10:35, inspect by 12:35
  x.minutes(45);   // 11:20
  const overview = async () => w.ok(h.request('/v1/sanitation', x.supervisor.a), 200);
  const shown = (v: Record<string, any>, id: string) => v.rounds.find((r: { id: string }) => r.id === id);
  assert.ok(!shown(await overview(), missed.id).overdue, 'within the grace period');
  x.minutes(45);   // 12:05
  const v1 = await overview();
  assert.equal(shown(v1, missed.id).overdue.kind, 'completion'); assert.ok(!shown(v1, round.id).overdue);
  const sweep = () => h.hospitality.sanitation.sweep();
  assert.deepEqual(await sweep(), { rounds: 1, actions: 0 });
  assert.deepEqual(await sweep(), { rounds: 0, actions: 0 }, 'once per level');
  const inbox = async (who: string) => (await w.ok(h.request('/v1/sanitation/notifications', who), 200)).notifications as { kind: string; subjectNumber: string; title: string }[];
  assert.ok((await inbox(x.supervisor.a)).some(n => n.kind === 'escalation' && n.subjectNumber === missed.number && /level 1/.test(n.title)));
  assert.ok((await inbox(x.cleaner.a)).some(n => n.kind === 'escalation' && n.subjectNumber === missed.number), 'the assigned cleaner is reminded');
  x.minutes(65);   // 13:10: the recorded round's inspection is 35 minutes overdue (level 1)
  assert.equal(shown(await overview(), round.id).overdue.kind, 'inspection');
  assert.deepEqual(await sweep(), { rounds: 1, actions: 0 });
  // Inspected now with a critical failure: the action is due at 17:10; inspection escalation ends with the inspection.
  const r = await w.ok(x.inspect(round, { i2: { owner: await x.pick('demo-cleaner', x.supervisor.a, 'owners'), itemNote: 'Soap dispensers empty' } }, x.accSupervisor), 200);
  assert.equal((await h.hospitalityStore.get('sanitationRounds', round.id))!.escalation, undefined);
  x.minutes(145);  // 15:35: the missed round reaches level 2 (4 hours after 11:30) and goes to the executive officer
  assert.deepEqual(await sweep(), { rounds: 1, actions: 0 });
  assert.equal((await h.hospitalityStore.get('sanitationRounds', missed.id))!.escalation!.level, 2);
  h.resetSessions();  // sessions last four hours
  const officer = await h.signIn('demo', 'executive-officer@temple-a');
  assert.ok((await inbox(officer)).some(n => n.kind === 'escalation' && n.subjectNumber === missed.number && /level 2/.test(n.title)));
  x.minutes(130);  // 17:45: the critical action is 35 minutes overdue
  assert.deepEqual(await sweep(), { rounds: 0, actions: 1 });
  assert.equal((await h.hospitalityStore.get('sanitationActions', r.actions[0].id))!.escalation!.level, 1);
  // SMS copies go through the local delivery adapter (shared with module 11) with retries; nothing leaves the process.
  const supervisor = await h.signIn('demo-sanitation-supervisor', 'sanitation-supervisor@temple-a');
  const log = (await w.ok(h.request('/v1/sanitation/notifications', supervisor), 200)).log as { channel: string; status: string; kind: string }[];
  assert.ok(log.some(n => n.channel === 'sms'));
  await h.hospitality.rituals.sweep();
  const after = (await w.ok(h.request('/v1/sanitation/notifications', supervisor), 200)).log as { channel: string; status: string }[];
  assert.ok(after.some(n => n.channel === 'sms' && n.status === 'sent'));
  // Deduplicated: one notification per recipient, channel and change.
  const keys = (await h.hospitalityStore.find('ritualNotifications', { module: 'sanitation' })).map(n => n.dedupeKey);
  assert.equal(new Set(keys).size, keys.length);
  // The ritual inbox of the same person never lists sanitation notifications.
  assert.ok((await h.hospitalityStore.find('ritualNotifications', { module: null })).every(n => !n.kind.startsWith('escalation')));
});

test('local reporting: per-area figures, first-time pass, failures, actions and the evidence events that feed the mart', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist();
  const { round, area } = await x.recorded();
  await w.ok(x.inspect(round, { i3: { severity: 'minor', owner: await x.pick('demo-cleaner', x.supervisor.a, 'owners'), itemNote: 'Tap dripping' } }), 200);
  const passed = await x.once(area.id, { times: '11:00', assignee: await x.pick('demo-cleaner') });
  x.minutes(30);
  await w.ok(x.inspect(await x.record(passed), {}, x.accSupervisor), 200);
  const report = await w.ok(h.request('/v1/sanitation/report', x.supervisor.a), 200);
  const s = report.summary;
  assert.deepEqual([s.rounds, s.submitted, s.inspected, s.firstTimePass, s.failedMinor, s.actionsOpen, s.closed], [2, 2, 2, 1, 1, 1, 1]);
  const row = report.byArea.find((r: { area: { id: string } }) => r.area.id === area.id);
  assert.deepEqual([row.rounds, row.inspected, row.firstTimePass, row.failedItems, row.actions], [2, 2, 1, 1, 1]);
  assert.equal(report.topFailures[0].item, 'TOILET: Taps and flush working');
  assert.equal((await h.request('/v1/sanitation/report?from=2026-01-01&to=2027-01-10', x.supervisor.a)).json().error, 'window_too_long');
  // The same facts are on the evidence chain (forwarded through the outbox to the mart): institution, record, round number and outcome.
  const inspections = (await x.events()).filter(e => e.action === 'sanitation.round.inspect' && e.outcome === 'allowed');
  assert.deepEqual(inspections.map(e => (e.detail as Record<string, unknown>).outcome).sort(), ['fail', 'pass']);
  assert.ok(inspections.every(e => e.institution === x.t('a') && e.record));
  const page = await h.request('/temple/sanitation/report', x.supervisor.a);
  assert.equal(page.status, 200); assert.match(page.text, /data-sanitation-report-areas/);
});

test('SN rules: validated parameters, synthetic fixtures change behaviour locally, production refuses activation and writes until every rule is departmental', async () => {
  assert.deepEqual(sanitationRuleIds, Array.from({ length: 16 }, (_, i) => 'SN-' + (i + 1)));
  const none = sanitationSettings([], false);
  assert.equal(none.productionReady, false); assert.deepEqual(none.missing, sanitationRuleIds);
  assert.ok('error' in validateSanitationParameters('SN-6', { criticalHours: 0 }));
  assert.ok('error' in validateSanitationParameters('SN-7', { escalateLevel1Minutes: 300, escalateLevel2Minutes: 60 }), 'level 2 must come after level 1');
  const version = (rule: string, synthetic: boolean, orderReference = 'G.O. SYN 1', parameters: Record<string, unknown> = {}) =>
    ({ id: rule, rule, version: 1, status: 'approved', parameters, ...(synthetic ? { synthetic: true } : {}), decision: { orderReference } }) as never;
  const fixtures = sanitationSettings(sanitationRuleIds.map(r => version(r, true, 'SYNTHETIC-FIXTURE/' + r, r === 'SN-6' ? { criticalHours: 2 } : {})), false);
  assert.equal(fixtures.settings.criticalHours, 2); assert.equal(fixtures.productionReady, false);
  assert.equal(sanitationSettings(sanitationRuleIds.map(r => version(r, true, 'SYNTHETIC-FIXTURE/' + r, { criticalHours: 2 })), true).settings.criticalHours, 4, 'fixtures never apply in production');
  assert.equal(sanitationSettings(sanitationRuleIds.map(r => version(r, false)), true).productionReady, true);

  const x = await sanitationWorld();
  const { w, h } = x;
  // Through the Ministry workflow (synthetic accounts: a labelled fixture): SN-2 without approval makes drafts usable at once; SN-6 shortens deadlines.
  const rule = async (id: string, parameters: Record<string, unknown>) => {
    const v = (await w.ok(h.request('/v1/hospitality/rules/propose', w.operator, { rule: id, jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' }))).version;
    await w.ok(h.request('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
    const decided = (await w.ok(h.request('/v1/hospitality/rules/decide', x.ruleDecider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + id, orderDate: w.today,
      authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200));
    assert.match(decided.drawerUrl, /^\/ministry\/sanitation\/rules\//);
    return decided.version;
  };
  assert.equal((await h.request('/v1/hospitality/rules/propose', w.operator, { rule: 'SN-6', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for SN-6 (invalid).', parameters: { criticalHours: 999 }, reason: 'Synthetic' })).json().error, 'invalid_parameters');
  const v2 = await rule('SN-2', { checklistApproval: false, maxChecklistItems: 10 });
  assert.equal(v2.synthetic, true);
  const c = (await w.ok(h.request('/v1/sanitation/checklists', x.drafter.a, { requestKey: w.next('chk'), code: 'TOILET', title: 'Toilet', items: 'Floor\nSoap; critical', reason: 'Fixture rule' }))).checklist;
  assert.deepEqual([c.status, c.decision.note], ['approved', 'SN-2: no independent approval required']);
  await rule('SN-6', { criticalHours: 2, majorHours: 12, minorHours: 48, maintenanceViaWorkOrder: true });
  const { round } = await x.recorded();
  const r = await w.ok(x.inspect(round, { i2: { owner: await x.pick('demo-cleaner', x.supervisor.a, 'owners'), itemNote: 'Soap missing' } }), 200);
  assert.equal(Date.parse(r.actions[0].dueAt) - h.clock().getTime(), 2 * 3_600_000);
  const overview = await w.ok(h.request('/v1/sanitation', x.supervisor.a), 200);
  assert.equal(overview.sources['SN-6'].state, 'approved-synthetic-fixture'); assert.equal(overview.productionReady, false);
  // Rules drawers for the Ministry.
  assert.equal((await h.request('/ministry/sanitation/rules?jurisdiction=syn-dist-1', w.operator)).status, 200);
  assert.match((await h.request('/ministry/sanitation/rules/SN-6?jurisdiction=syn-dist-1', w.operator)).text, /approved \(synthetic\)/);
  // Production: activation refused while rules are not departmental, and every write refused for a temple already active.
  const prod = makeHospitalityServices(h.hospitalityStore, h.access, { clock: h.clock, registry: h.registryStore, production: true });
  const change = await prod.accommodation.core.proposeModule(tokenOf(w.operator), { temple: x.t('b'), module: 'sanitation', state: 'suspended', reason: 'Production check' });
  assert.ok(change.id);
  const fresh = await h.signIn('demo', 'executive-officer@temple-a');
  await assert.rejects(prod.sanitation.createArea(tokenOf(fresh), { requestKey: w.next('area'), code: 'PROD-1', name: 'Area', category: 'toilets', location: 'North', checklistCode: 'TOILET' }),
    (e: Error) => e.message === 'sanitation_rules_pending');
  assert.ok((await h.events()).some(e => e.action === 'sanitation.area.create' && e.outcome === 'denied' && e.reason === 'sanitation_rules_pending'));
});

test('module enablement by two Ministry people, suspended module refuses new work, and the right-drawer pages per role', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist();
  const a = await x.area();
  // Suspension (two people): no new rounds while suspended; records stay readable.
  const proposed = await w.ok(h.request('/v1/hospitality/module/propose', w.operator, { temple: x.t('a'), module: 'sanitation', state: 'suspended', reason: 'Synthetic suspension' }));
  assert.equal(proposed.drawerUrl, '/ministry/sanitation');
  assert.equal((await h.request('/v1/hospitality/module/decide', w.operator, { change: proposed.change.id, decision: 'approve', reason: 'Self approval' })).status, 403);
  await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: proposed.change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  assert.equal((await x.schedule(a.id)).status, 409);
  assert.equal((await h.request('/v1/sanitation', x.supervisor.a)).json().moduleState, 'suspended');
  const back = await w.ok(h.request('/v1/hospitality/module/propose', w.operator, { temple: x.t('a'), module: 'sanitation', state: 'active', reason: 'Synthetic resume' }));
  await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: back.change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const r = await x.once(a.id, { assignee: await x.pick('demo-cleaner') });
  // Pages: the supervisor sees the board and full pages; the cleaner sees only assigned work; navigation shows the module to the right roles.
  const board = await h.request('/temple/sanitation', x.supervisor.a);
  assert.equal(board.status, 200); assert.match(board.text, /data-sanitation-rounds/); assert.match(board.text, /data-schedule-rounds/);
  for (const path of ['/temple/sanitation/schedule', '/temple/sanitation/checklists', '/temple/sanitation/notifications', '/temple/sanitation/rounds/' + r.id, '/temple/sanitation/areas/' + a.id]) {
    const p = await h.request(path, x.supervisor.a);
    assert.equal(p.status, 200, path);
    assert.match(p.text, /data-am-page="sanitation-/, path); assert.doesNotMatch(p.text, /data-opens-drawer/, path);
  }
  const officerPage = await h.request('/temple/sanitation/areas/new', x.officer.a);
  assert.match(officerPage.text, /sanitation-area-create/);
  const mine = await h.request('/temple/sanitation', x.cleaner.a);
  assert.equal(mine.status, 200); assert.match(mine.text, /assigned to you/); assert.doesNotMatch(mine.text, /data-sanitation-areas/);
  assert.match(mine.text, /href="\/temple\/sanitation"/);
  assert.equal((await h.request('/temple/sanitation/areas/new', x.cleaner.a)).text.includes('sanitation-area-create'), false);
  const nav = await h.request('/temple', w.cashier);
  assert.doesNotMatch(nav.text, /href="\/temple\/sanitation"/, 'cashiers do not see the module');
  // The executive officer's checklist drawer offers no decision on their own draft.
  const draft = (await w.ok(h.request('/v1/sanitation/checklists', x.drafter.a, { requestKey: w.next('chk'), code: 'TOILET', title: 'Version 2', items: 'Floor\nSoap; critical', reason: 'Second version' }))).checklist;
  assert.doesNotMatch((await h.request('/temple/sanitation/checklists/' + draft.id, x.drafter.a)).text, /sanitation-checklist-decide/);
  assert.match((await h.request('/temple/sanitation/checklists/' + draft.id, x.approver.a)).text, /sanitation-checklist-decide/);
});
