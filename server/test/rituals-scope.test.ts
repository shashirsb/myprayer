// Calendar and ritual fulfilment (module 11), full agreed scope beyond the first slice:
//   - CR-1 … CR-12 as configurable policy: each rule's proposed value applies as a demo default; an approved version (here a labelled synthetic
//     fixture) changes behaviour; production refuses to use the module until every rule is decided by the department.
//   - Temple-scoped panchanga and utsava calendar sources with two-person approval, adoption, checksummed entries and provenance on every
//     occurrence scheduled from them.
//   - Priest qualifications (recorded, verified by a different approver, revoked) checked at assignment.
//   - Cross-temple overlap for the same priest without revealing the other temple.
//   - Notifications for assignment, schedule and cancellation changes with deduplication, retries and the local delivery adapter.
// Booking/refund settlement on cancellation is in test/rituals-bookings.test.ts.
// Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoPerson, demoPriest, demoSecondPriest } from '../dev/demo.ts';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { panchangaProposal, syntheticPanchanga, utsavaProposal } from '../dev/rituals-fixtures.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { ritualRuleIds, ritualSettings, validateRitualParameters } from '../src/rituals-policy.ts';
import { parseEntries } from '../src/rituals-calendar.ts';
import { ritualWorld } from './ritual-world.ts';

test('CR rules: every rule has a proposed value, rationale and approver; parameters are validated; only departmental decisions make production ready', () => {
  assert.deepEqual(ritualRuleIds, Array.from({ length: 12 }, (_, i) => 'CR-' + (i + 1)));
  const none = ritualSettings([], false);
  assert.equal(none.productionReady, false); assert.deepEqual(none.missing, ritualRuleIds); assert.equal(none.policy.source, 'demo-default');
  assert.ok(Object.values(none.sources).every(s => s.state === 'demo-default'));
  assert.deepEqual(validateRitualParameters('CR-2', { minDuration: 500, maxDuration: 100 }), { error: 'invalid_parameters', field: 'minDuration' });
  assert.equal('error' in validateRitualParameters('CR-3', { repeats: ['daily'] }), true, 'CR-3 must keep one-off rituals');
  assert.equal('error' in validateRitualParameters('CR-6', { bufferMinutes: 999 }), true);
  const ok = validateRitualParameters('CR-6', { bufferMinutes: '15' });
  assert.ok('parameters' in ok && ok.parameters.bufferMinutes === 15 && ok.parameters.crossTemple === true, 'defaults filled in');
  const version = (rule: string, synthetic: boolean, orderReference = 'G.O. SYN 1', parameters: Record<string, unknown> = {}) =>
    ({ id: rule, rule, version: 1, status: 'approved', parameters, ...(synthetic ? { synthetic: true } : {}), decision: { orderReference } }) as never;
  // Synthetic fixtures apply locally but never count for production; an order reference marked SYNTHETIC never counts either.
  const fixtures = ritualSettings(ritualRuleIds.map(r => version(r, true, 'SYNTHETIC-FIXTURE/' + r, r === 'CR-6' ? { bufferMinutes: 20 } : {})), false);
  assert.equal(fixtures.settings.bufferMinutes, 20); assert.equal(fixtures.sources['CR-6'].state, 'approved-synthetic-fixture'); assert.equal(fixtures.productionReady, false);
  assert.equal(ritualSettings(ritualRuleIds.map(r => version(r, false, 'SYNTHETIC-ORDER')), true).productionReady, false);
  // In production, a rule without a departmental decision is missing and its fixture value is not applied.
  const prodFixture = ritualSettings([version('CR-6', true, 'SYNTHETIC-FIXTURE/CR-6', { bufferMinutes: 20 })], true);
  assert.equal(prodFixture.settings.bufferMinutes, 0); assert.ok(prodFixture.missing.includes('CR-6'));
  const departmental = ritualSettings(ritualRuleIds.map(r => version(r, false)), true);
  assert.equal(departmental.productionReady, true); assert.deepEqual(departmental.missing, []); assert.equal(departmental.policy.source, 'approved');
});

test('CR rules through the approval workflow change behaviour: buffer, steps, repeats, qualifications and self-assignment, on-behalf fulfilment', async () => {
  const x = await ritualWorld();
  const { w, h, S } = x;
  // Before: demo defaults, labelled, and the rule list names the approver of each.
  const before = await w.ok(h.request('/v1/rituals', x.lead.a), 200);
  assert.equal(before.rules['CR-6'].state, 'demo-default');
  assert.equal(before.productionReady, false);
  const back = await x.once({ date: '2027-01-11', start: '07:00', durationMinutes: '60' });
  await w.ok(x.assign(back.id, demoPriest), 200);
  const soon = await x.once({ seva: S.archane.id, date: '2027-01-10', start: '10:30', durationMinutes: '15' });
  await w.ok(x.assign(soon.id, demoPriest), 200);
  // Invalid parameters are refused at proposal; a non-Ministry person cannot propose.
  const bad = await h.request('/v1/hospitality/rules/propose', w.operator, { rule: 'CR-2', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for CR-2 (invalid).', parameters: { minDuration: 500 }, reason: 'Synthetic' });
  assert.equal(bad.status, 400); assert.equal(bad.json().error, 'invalid_parameters');
  assert.equal((await h.request('/v1/hospitality/rules/propose', x.officer.a, { rule: 'CR-6', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for CR-6.', reason: 'Not Ministry' })).status, 403);
  // CR-6: a 30-minute buffer between one priest's rituals.
  const v6 = await x.rule('CR-6', { bufferMinutes: 30 });
  assert.equal(v6.synthetic, true); assert.equal(v6.parameters.bufferMinutes, 30);
  const adjacent = await x.once({ seva: S.archane.id, date: '2027-01-11', start: '08:15', durationMinutes: '30' });
  assert.equal((await x.assign(adjacent.id, demoPriest)).json().error, 'priest_unavailable');
  const later = await x.once({ seva: S.archane.id, date: '2027-01-11', start: '08:30', durationMinutes: '30' });
  await w.ok(x.assign(later.id, demoPriest), 200);
  // CR-2: 15-minute steps; CR-3: only one-off and weekly rituals.
  await x.rule('CR-2', { minuteStep: 15 });
  assert.equal((await x.schedule({ date: '2027-01-12', start: '07:10' })).json().error, 'invalid_start_time');
  await x.rule('CR-3', { repeats: ['once', 'weekly'] });
  assert.equal((await x.schedule({ date: '2027-01-12', repeat: 'daily', until: '2027-01-13' })).json().error, 'repeat_not_allowed');
  // CR-5: the ritual lead may not assign themself.
  await x.rule('CR-5', { leadMayAssignSelf: false });
  const own = await x.once({ seva: S.archane.id, date: '2027-01-12', start: '18:00', durationMinutes: '30' });
  assert.equal((await x.assign(own.id, demoPerson)).json().error, 'ritual_self_assignment_refused');
  // CR-7: only the assigned priest records the ritual.
  await x.rule('CR-7', { onBehalf: false });
  h.advance(50 * 60_000);   // 10:50 IST: the 10:30 ritual has ended
  assert.equal((await x.fulfil(soon.id, { note: 'Recorded on behalf (synthetic)' }, x.lead.a)).json().error, 'on_behalf_not_allowed');
  await w.ok(x.fulfil(soon.id), 200);
  // The calendar labels which rules are fixtures and which are still demo defaults; the module is never production ready on fixtures.
  const after = await w.ok(h.request('/v1/rituals', x.lead.a), 200);
  const states = Object.fromEntries(Object.entries(after.rules as Record<string, { state: string }>).map(([id, r]) => [id, r.state]));
  for (const r of ['CR-2', 'CR-3', 'CR-5', 'CR-6', 'CR-7']) assert.equal(states[r], 'approved-synthetic-fixture', r);
  for (const r of ['CR-1', 'CR-4', 'CR-8', 'CR-9', 'CR-10', 'CR-11', 'CR-12']) assert.equal(states[r], 'demo-default', r);
  assert.equal(after.productionReady, false);
  // Every occurrence records the policy it was created under.
  const page = await h.request('/temple/rituals/calendar', x.lead.a);
  assert.match(page.text, /data-rule-state="CR-6:approved-synthetic-fixture"/);
  const events = (await h.events()).filter(e => e.action === 'hospitality.rules.approve');
  assert.ok(events.length >= 5 && events.every(e => String(e.detail?.orderReference).startsWith('SYNTHETIC-FIXTURE/')));
});

test('production gate: the module cannot be activated or used in production until every CR rule is decided by the department', async () => {
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
    lead: { personId: 'syn-lead', assignment: assignmentFor('ritual-lead', A), synthetic: true },
    officer: { personId: 'syn-officer', assignment: assignmentFor('executive-officer', A), synthetic: true },
  };
  const h = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true });
  const change = await h.accommodation.core.proposeModule('operator', { temple: A.institution, module: 'rituals', state: 'active', reason: 'Synthetic production check' });
  const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);
  await assert.rejects(h.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), has('ritual_rules_pending'));
  // Even a temple whose module state was set elsewhere is refused at every write in production.
  await assert.rejects(h.rituals.schedule('lead', { requestKey: 'prod-gate-key-0001', seva: '00000000-0000-4000-8000-000000000000', date: '2027-01-11', start: '07:00' }), has('ritual_rules_pending'));
  await assert.rejects(h.rituals.config.proposeSource('officer', utsavaProposal('2027-01-10', 'prod-gate-key-0002')), has('ritual_rules_pending'));
  await assert.rejects(h.rituals.declareBlackout('officer', { requestKey: 'prod-gate-key-0003', day: '2027-02-01', category: 'grahana', reason: 'Synthetic' }), has('ritual_rules_pending'));
  const refused = (await evidence.all()).filter(e => e.reason === 'ritual_rules_pending');
  assert.ok(refused.length >= 2, 'refusals evidenced');
});

test('calendar sources: two-person panchanga and utsava approval, adoption, checksummed entries, festival and tithi scheduling with provenance', async () => {
  const x = await ritualWorld();
  const { w, h, S } = x;
  assert.deepEqual(parseEntries('2027-01-12; ekadashi; shukla; Synthetic festival\n# comment\n2027-01-13; dwadashi', '2027-01-01', '2027-01-31'),
    { entries: [{ ref: '2027-01-12#1', day: '2027-01-12', tithi: 'ekadashi', paksha: 'shukla', festival: 'Synthetic festival' }, { ref: '2027-01-13#1', day: '2027-01-13', tithi: 'dwadashi' }] });
  assert.deepEqual(parseEntries('2027-03-12; ekadashi', '2027-01-01', '2027-01-31'), { error: 'invalid_entries' });
  // Before any source: no festival can be scheduled, and a tithi needs an adopted panchanga.
  assert.equal((await x.schedule({ repeat: 'tithi', tithi: 'ekadashi', date: '2027-01-11', until: '2027-02-28' })).json().error, 'no_adopted_panchanga');
  // 1. The Ministry registry operator proposes a statewide panchanga edition (synthetic fixture, not astronomical); a temple cannot.
  const pnc = panchangaProposal('2027-01-01', 120, w.next('pnc'));
  const proposed = await w.ok(h.request('/v1/rituals/sources', w.operator, pnc));
  assert.match(proposed.source.number, /^syn-state\/PNC\/0001$/); assert.equal(proposed.source.status, 'proposed'); assert.equal(proposed.source.entries.length, 120);
  assert.match(proposed.source.checksum, /^[0-9a-f]{64}$/);
  assert.equal((await h.request('/v1/rituals/sources', w.operator, pnc)).json().replayed, true);
  assert.equal((await h.request('/v1/rituals/sources', w.operator, { ...pnc, edition: 'SYN-OTHER' })).json().error, 'request_key_reused');
  assert.equal((await h.request('/v1/rituals/sources', w.operator, { ...pnc, requestKey: w.next('pnc'), entries: '2028-01-01; ekadashi' })).json().error, 'invalid_entries');
  // 2. Not yet approved: adoption refused; the proposer cannot decide their own edition; a different registry approver approves.
  assert.equal((await h.request('/v1/rituals/sources/adopt', x.officer.a, { source: proposed.source.id, reason: 'Adopting the state edition' })).json().error, 'source_not_approved');
  const decide = (who: string, source: string, decision = 'approve') => h.request('/v1/rituals/sources/decide', who, { source, decision, note: 'Synthetic decision on the fixture edition' });
  assert.equal((await decide(w.operator, proposed.source.id)).status, 403);
  assert.equal((await decide(x.officer.a, proposed.source.id)).status, 403);
  assert.equal((await decide(w.approver, proposed.source.id)).status, 403, 'a district-bound approver cannot decide a statewide edition');
  await w.ok(decide(x.ruleDecider, proposed.source.id), 200);
  assert.equal((await decide(x.ruleDecider, proposed.source.id)).json().error, 'source_already_decided');
  // 3. The executive officer of A adopts it; B has not, so B cannot schedule by tithi.
  const adopted = await w.ok(h.request('/v1/rituals/sources/adopt', x.officer.a, { source: proposed.source.id, reason: 'Adopting the state edition (synthetic)' }));
  assert.equal(adopted.adoption.sourceNumber, proposed.source.number); assert.equal(adopted.adoption.checksum, proposed.source.checksum);
  // 4. Temple A submits its utsava calendar; only the jurisdictional catalogue reviewer decides it; temple B never sees it.
  const uts = await w.ok(h.request('/v1/rituals/sources', x.officer.a, utsavaProposal('2027-01-10', w.next('uts'), 5)));
  assert.match(uts.source.number, /\/UTS\/0001$/); assert.equal(uts.source.institution, w.temple('a'));
  assert.equal((await decide(x.lead.a, uts.source.id)).status, 403);
  assert.equal((await h.request('/v1/rituals/source?id=' + uts.source.id, x.lead.b)).status, 403);
  await w.ok(decide(x.catalogueReviewer, uts.source.id), 200);
  const srcB = await w.ok(h.request('/v1/rituals/sources', x.lead.b), 200);
  assert.ok(!JSON.stringify(srcB).includes(uts.source.id), 'B never sees A utsava calendar');
  // 5. The calendar lists the festivals from both sources.
  const cal = await w.ok(h.request('/v1/rituals', x.lead.a), 200);
  const names = cal.festivals.map((f: { festival: string }) => f.festival);
  for (const n of ['Brahmotsava (synthetic)', 'Rathotsava (synthetic)', 'Purnima utsava (synthetic)']) assert.ok(names.includes(n), n);
  // 6. Festival series from the utsava calendar (form field festivalPick "sourceId|festival"): one occurrence per festival day with provenance.
  const fest = await w.ok(x.schedule({ repeat: 'festival', festivalPick: uts.source.id + '|Brahmotsava (synthetic)', date: '2027-01-10', start: '18:00', durationMinutes: '90' }));
  assert.deepEqual(fest.occurrences.map((o: { day: string }) => o.day), ['2027-01-15', '2027-01-16', '2027-01-17']);
  assert.deepEqual(fest.occurrences.map((o: { calendarRef: { entryRef: string } }) => o.calendarRef.entryRef), ['2027-01-15#1', '2027-01-16#1', '2027-01-17#1']);
  assert.equal(fest.series.provenance.sourceNumber, uts.source.number); assert.equal(fest.series.provenance.checksum, uts.source.checksum);
  // A blackout on a festival day is skipped like any other day.
  await w.ok(x.blackout('2027-01-20'));
  // 7. Tithi series from the adopted panchanga: every ekadashi until the end of February (synthetic cycle).
  const expected = syntheticPanchanga('2027-01-11', 49).filter(e => e.tithi === 'ekadashi').map(e => e.day).filter(d => d !== '2027-01-20');
  const ek = await w.ok(x.schedule({ seva: S.archane.id, repeat: 'tithi', tithi: 'ekadashi', date: '2027-01-11', until: '2027-02-28', start: '06:00', durationMinutes: '30' }));
  assert.deepEqual(ek.occurrences.map((o: { day: string }) => o.day), expected);
  assert.ok(ek.occurrences.every((o: { calendarRef: { tithi: string; sourceNumber: string } }) => o.calendarRef.tithi === 'ekadashi' && o.calendarRef.sourceNumber === proposed.source.number));
  // 8. A festival from a source the temple cannot use is refused; the evidence names the source and checksum.
  assert.equal((await x.schedule({ repeat: 'festival', festivalPick: uts.source.id + '|Brahmotsava (synthetic)', date: '2027-01-11', start: '19:00' }, x.lead.b)).json().error, 'seva_not_found');
  assert.equal((await x.schedule({ seva: S.kumkum.id, repeat: 'festival', festivalPick: uts.source.id + '|Brahmotsava (synthetic)', date: '2027-01-11', start: '19:00' }, x.lead.b)).json().error, 'source_not_available');
  const series = (await h.events()).find(e => e.action === 'ritual.series.create' && e.record === fest.series.id)!;
  assert.equal(series.detail?.source, uts.source.number); assert.equal(series.detail?.sourceChecksum, uts.source.checksum);
  // 9. The drawer shows the provenance.
  const drawer = await h.request('/temple/rituals/series/' + fest.series.id, x.lead.a);
  assert.match(drawer.text, /data-series-provenance/); assert.ok(drawer.text.includes(uts.source.number));
  // 10. The Ministry sees the statewide source list; a registry approver of another district does not see A's utsava calendar.
  const m = await w.ok(h.request('/v1/rituals/sources', w.approverDist2), 200);
  assert.ok(m.sources.some((s: { id: string }) => s.id === proposed.source.id) && !m.sources.some((s: { id: string }) => s.id === uts.source.id));
});

test('qualifications: recorded, verified by a different approver, checked at assignment and revoked', async () => {
  const x = await ritualWorld();
  const { w, h, S } = x;
  const record = (person: string, code: string, who = x.officer.a) => h.request('/v1/rituals/qualifications', who, { requestKey: w.next('qal'), person, code, evidence: 'SYN-CERT-' + code });
  // The seva requires Shaiva agama and Sri Rudram (executive officer); no requirement elsewhere.
  await w.ok(h.request('/v1/rituals/seva-profiles', x.officer.a, { seva: S.rudra.id, required: ['agama-shaiva', 'veda-rudram'] }));
  assert.equal((await h.request('/v1/rituals/seva-profiles', x.lead.a, { seva: S.rudra.id, required: ['homa'] })).status, 403);
  assert.equal((await h.request('/v1/rituals/seva-profiles', x.officer.a, { seva: S.rudra.id, required: ['astrology'] })).json().error, 'invalid_qualification');
  const o = await x.once();
  assert.equal((await x.assign(o.id, demoPriest)).json().error, 'priest_not_qualified');
  // Recorded but not verified does not count; the recorder cannot verify; a staff-assignment approver of another temple cannot either.
  const q1 = (await w.ok(record(demoPriest, 'agama-shaiva'))).qualification;
  const q2 = (await w.ok(record(demoPriest, 'veda-rudram'))).qualification;
  assert.equal((await record(demoPriest, 'agama-shaiva')).json().error, 'qualification_exists');
  assert.equal((await record('demo-asset-custodian', 'homa')).json().error, 'not_a_temple_priest');
  assert.equal((await x.assign(o.id, demoPriest)).json().error, 'priest_not_qualified');
  assert.equal((await h.request('/v1/rituals/qualifications/verify', x.officer.a, { qualification: q1.id })).status, 403);
  assert.equal((await h.request('/v1/rituals/qualifications/verify', x.grantApprover.b, { qualification: q1.id })).status, 403);
  const verifierPage = await h.request('/temple/rituals/qualifications', x.grantApprover.a);
  assert.equal(verifierPage.status, 200); assert.match(verifierPage.text, /data-form="qualification-verify-/);
  assert.equal((await h.request('/temple/rituals', x.grantApprover.a)).status, 404, 'the calendar itself stays closed to the verifier');
  await w.ok(h.request('/v1/rituals/qualifications/verify', x.grantApprover.a, { qualification: q1.id }), 200);
  assert.equal((await x.assign(o.id, demoPriest)).json().error, 'priest_not_qualified', 'still one missing');
  await w.ok(h.request('/v1/rituals/qualifications/verify', x.grantApprover.a, { qualification: q2.id }), 200);
  const assigned = await w.ok(x.assign(o.id, demoPriest), 200);
  assert.deepEqual(assigned.occurrence.assignment.qualifications, ['agama-shaiva', 'veda-rudram']);
  // The calendar offers only qualified priests as such (missing list per priest); the other priest is not qualified.
  const detail = await w.ok(h.request('/v1/rituals/occurrence?id=' + o.id, x.lead.a), 200);
  assert.deepEqual(detail.priests.find((p: { personId: string }) => p.personId === demoSecondPriest).missing, ['agama-shaiva', 'veda-rudram']);
  assert.deepEqual(detail.priests.find((p: { personId: string }) => p.personId === demoPriest).missing, []);
  // Qualifications are per temple: temple B does not see A's records.
  const listB = await w.ok(h.request('/v1/rituals/qualifications', x.officer.b), 200);
  assert.ok(!listB.records.length);
  // Revocation stops new assignments (the existing assignment stays, its history shows what was checked).
  await w.ok(h.request('/v1/rituals/qualifications/revoke', x.officer.a, { qualification: q2.id, reason: 'Certificate withdrawn (synthetic)' }), 200);
  assert.equal((await h.request('/v1/rituals/qualifications/revoke', x.officer.a, { qualification: q2.id, reason: 'Again (synthetic)' })).json().error, 'qualification_already_revoked');
  const o2 = await x.once({ date: '2027-01-12' });
  assert.equal((await x.assign(o2.id, demoPriest)).json().error, 'priest_not_qualified');
  const actions = (await x.events()).map(e => e.action + ':' + e.outcome + ':' + (e.reason ?? ''));
  for (const a of ['ritual.qualification.record:allowed:', 'ritual.qualification.verify:allowed:', 'ritual.qualification.revoke:allowed:', 'ritual.priest.assign:denied:priest_not_qualified',
    'ritual.seva.profile:allowed:']) assert.ok(actions.includes(a), a);
  // The qualifications page renders the records and requirement.
  const page = await h.request('/temple/rituals/qualifications', x.officer.a);
  assert.equal(page.status, 200); assert.match(page.text, /data-qualification="demo-priest:agama-shaiva:verified"/);
});

test('cross-temple overlap: one priest never serves two temples at once; concurrent assignments at A and B leave exactly one; no detail leaks', async () => {
  const x = await ritualWorld();
  const { w, S } = x;
  for (let round = 0; round < 6; round++) {
    const day = '2027-01-' + String(11 + round).padStart(2, '0');
    const a = await x.once({ date: day, start: '07:00', durationMinutes: '60' });
    const b = await x.once({ seva: S.kumkum.id, date: day, start: '07:30', durationMinutes: '60' }, x.lead.b);
    const [ra, rb] = await Promise.all([x.assign(a.id, demoPriest), x.assign(b.id, demoPriest, {}, x.lead.b)]);
    const statuses = [ra.status, rb.status].sort();
    assert.deepEqual(statuses, [200, 409], `round ${round}: exactly one wins`);
    const loser = ra.status === 409 ? ra : rb;
    assert.ok(['priest_unavailable_elsewhere'].includes(loser.json().error), loser.text);
    assert.deepEqual(Object.keys(loser.json()), ['error']);
  }
  // Releasing at A (cancellation) frees the priest for B.
  const a = await x.once({ date: '2027-01-25', start: '07:00', durationMinutes: '60' });
  const b = await x.once({ seva: S.kumkum.id, date: '2027-01-25', start: '07:00', durationMinutes: '60' }, x.lead.b);
  await w.ok(x.assign(a.id, demoPriest), 200);
  assert.equal((await x.assign(b.id, demoPriest, {}, x.lead.b)).json().error, 'priest_unavailable_elsewhere');
  await w.ok(x.cancel(a.id), 200);
  await w.ok(x.assign(b.id, demoPriest, {}, x.lead.b), 200);
});

test('notifications: assignment, reassignment, reschedule and cancellation notify once per change; delivery retries with backoff and never delivers twice', async () => {
  const x = await ritualWorld();
  const { w, h, S } = x;
  const delivery = (h as unknown as { ritualDelivery: { delivered: Map<string, unknown>; calls: number; script: (...s: ('fail' | 'lose_response')[]) => void } }).ritualDelivery;
  const rituals = (h as unknown as { hospitality: { rituals: { deliver: () => Promise<{ sent: number; failed: number; retried: number }> } } }).hospitality.rituals;
  const o = await x.once({ seva: S.archane.id, date: '2027-01-11', start: '18:00', durationMinutes: '30' });
  const body = { occurrence: o.id, priest: demoPriest, requestKey: 'asg-fixed-key-0001' };
  await w.ok(h.request('/v1/rituals/assign', x.lead.a, body), 200);
  assert.equal((await h.request('/v1/rituals/assign', x.lead.a, body)).json().replayed, true);
  // The priest's inbox: one "assigned" notification despite the replay.
  const inbox = await w.ok(h.request('/v1/rituals/notifications', x.priest.a), 200);
  assert.deepEqual(inbox.notifications.map((n: { kind: string }) => n.kind), ['assigned']);
  assert.match(inbox.notifications[0].body, /18:00–18:30 IST/);
  // Temple B's priest view never shows A's notifications.
  assert.equal((await w.ok(h.request('/v1/rituals/notifications', x.priest.b), 200)).notifications.length, 0);
  // Reassignment notifies both priests; reschedule notifies the new priest; cancellation notifies the priest.
  await w.ok(x.assign(o.id, demoSecondPriest, { reason: 'Priest swap (synthetic)' }), 200);
  await w.ok(h.request('/v1/rituals/reschedule', x.lead.a, { occurrence: o.id, requestKey: w.next('rsc'), date: '2027-01-12', start: '18:30', reason: 'Moved for the evening procession (synthetic)' }), 200);
  const second = await w.ok(h.request('/v1/rituals/notifications', x.second), 200);
  assert.deepEqual(second.notifications.map((n: { kind: string }) => n.kind).sort(), ['assigned', 'rescheduled']);
  await w.ok(x.cancel(o.id), 200);
  assert.deepEqual((await w.ok(h.request('/v1/rituals/notifications', x.second), 200)).notifications.map((n: { kind: string }) => n.kind).sort(), ['assigned', 'cancelled', 'rescheduled']);
  assert.deepEqual((await w.ok(h.request('/v1/rituals/notifications', x.priest.a), 200)).notifications.map((n: { kind: string }) => n.kind).sort(), ['assigned', 'unassigned']);
  // Mark read: own only.
  const mine = (await w.ok(h.request('/v1/rituals/notifications', x.priest.a), 200)).notifications[0];
  assert.equal((await h.request('/v1/rituals/notifications/read', x.second, { notification: mine.id })).json().error, 'notification_not_found');
  await w.ok(h.request('/v1/rituals/notifications/read', x.priest.a, { notification: mine.id }), 200);
  // SMS copies go through the delivery adapter: first attempt fails (retry later), second loses the response (delivered, not recorded),
  // the third is deduplicated by the provider key; everything ends sent exactly once.
  delivery.script('fail', 'lose_response');
  const first = await rituals.deliver();
  assert.deepEqual(first, { sent: 3, failed: 0, retried: 2 });
  assert.deepEqual(await rituals.deliver(), { sent: 0, failed: 0, retried: 0 }, 'not before the backoff');
  h.advance(61_000);
  assert.deepEqual(await rituals.deliver(), { sent: 2, failed: 0, retried: 0 });
  assert.equal(delivery.delivered.size, 5, 'five SMS notifications delivered once each (the lost response was not delivered again)');
  const log = (await w.ok(h.request('/v1/rituals/notifications', x.lead.a), 200)).log;
  assert.ok(log.filter((n: { channel: string }) => n.channel === 'sms').every((n: { status: string }) => n.status === 'sent'));
  assert.equal(Math.max(...log.map((n: { attempts: number }) => n.attempts)), 2);
  // Permanent failure: after the attempt limit the notification is failed and evidenced.
  const o2 = await x.once({ seva: S.archane.id, date: '2027-01-13', start: '18:00', durationMinutes: '30' });
  await w.ok(x.assign(o2.id, demoPriest), 200);
  delivery.script('fail', 'fail', 'fail', 'fail', 'fail');
  for (let i = 0; i < 5; i++) { await rituals.deliver(); h.advance(1_000_000); }
  const failed = (await w.ok(h.request('/v1/rituals/notifications', x.lead.a), 200)).log.find((n: { status: string }) => n.status === 'failed');
  assert.ok(failed && failed.attempts === 5);
  const ev = (await h.events()).filter(e => e.action === 'ritual.notification.deliver');
  assert.ok(ev.some(e => e.outcome === 'denied' && e.detail?.outcome === 'failed') && ev.some(e => e.detail?.outcome === 'retry'));
  // The inbox page renders.
  const page = await h.request('/temple/rituals/notifications', x.priest.a);
  assert.equal(page.status, 200); assert.match(page.text, /data-notification="assigned:/);
  void demoLogin;
});
