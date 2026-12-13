// Module 18 (Government Oversight): red-flag rules, deduplication, escalation, response and closure, remediation and visits, scope on counts, records and exports.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only; each Ministry persona is a different person.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoRegistryApprover, demoRegistryOperator, demoOvAssistant, demoOvAuditor, demoOvDeputy, demoOvSecondDeputy, demoOvSecondInspector, demoOvStateReader, demoGovCommissioner, demoGovInspector, demoGovReviewer, demoLogin } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { oversightDefaults, oversightSettings } from '../src/oversight-policy.ts';
import { addDays } from '../src/hospitality-core.ts';

const C = 'syn-temple-c';

async function world(options: { c?: boolean } = {}) {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], oversight: ['a', 'b'] } });
  const h = w.h;
  if (options.c) {
    const proposed = await h.request('/v1/hospitality/module/propose', w.operator, { temple: C, module: 'oversight', state: 'active', reason: 'Synthetic module change' });
    assert.equal(proposed.status, 201, proposed.text);
    const decided = await h.request('/v1/hospitality/module/decide', w.approverDist2, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' });
    assert.equal(decided.status, 200, decided.text);
  }
  w.minute();
  const sign = (login: string, assignment: string) => h.signIn(login, assignment);
  const refresh = async () => (w.minute(), {
    deputy: await sign(demoOvDeputy, 'deputy-commissioner@syn-state@syn-dist-1'),
    secondDeputy: await sign(demoOvSecondDeputy, 'deputy-commissioner@syn-state@syn-dist-1'),
    deputy2: await sign(demoOvDeputy, 'deputy-commissioner@syn-state@syn-dist-2'),
    assistant: await sign(demoOvAssistant, 'assistant-commissioner@syn-state@syn-dist-1'),
    auditor: await sign(demoOvAuditor, 'ministry-auditor@syn-state@syn-dist-1'),
    reader: await sign(demoOvStateReader, 'state-oversight-reader@syn-state'),
    commissioner: await sign(demoGovCommissioner, 'hrice-commissioner@syn-state'),
    inspector: await sign(demoOvSecondInspector, 'inspector@syn-state@syn-dist-1'),
    otherInspector: await sign(demoGovInspector, 'inspector@syn-state@syn-dist-1'),
    eoA: await sign(demoLogin, 'executive-officer@temple-a'),
    eoB: await sign(demoLogin, 'executive-officer@temple-b'),
  });
  let who = await refresh();
  let n = 0;
  // An unpaid rent demand `late` days past due: the simplest synthetic signal for OV-1 (rent_overdue, 30 days by default).
  const rent = (temple: string, late: number, tag = String(++n)) => h.hospitalityStore.transact(async tx => {
    await tx.insert('rentDemands', { id: randomUUID(), institution: temple, number: 'SYN/RD/' + tag, seq: n, requestKey: 'rent-key-' + tag.padStart(6, '0'), leaseId: 'lease-' + tag, leaseNumber: 'L-' + tag, propertyId: 'p-' + tag,
      propertyNumber: 'P-' + tag, period: '2026-12', dueOn: addDays(w.today, -late), amountMinor: 500000, receivedMinor: 0, receiptIds: [], status: 'open', raisedBy: 'synthetic', raisedAt: new Date(h.clock()).toISOString(), version: 1, synthetic: true } as never);
  });
  const scan = (who0: string, temple?: string) => h.request('/v1/oversight/scan', who0, temple ? { temple } : {});
  const flags = async (who0: string, query = '') => (await w.ok(h.request('/v1/oversight/flags' + query, who0), 200)) as { total: number; flags: { id: string; number: string; institution: string; kind: string; severity: string; status: string; live: boolean; level: number }[] };
  const dash = async (who0: string) => (await w.ok(h.request('/v1/oversight/dashboard', who0), 200)) as Record<string, any>;
  const respond = (who0: string, flag: string, extra: Record<string, unknown> = {}) => h.request('/v1/oversight/flags/respond', who0, { flag, requestKey: w.next('rs'), text: 'Synthetic response: the rent will be collected this week.', ...extra });
  const wait = async (days: number) => { h.advance(days * 86_400_000); h.resetSessions(); who = await refresh(); return who; };
  return { w, h, rent, scan, flags, dash, respond, wait, get who() { return who; }, refresh };
}

test('rule triggering: thresholds, kinds and inactive modules decide what is flagged; severity follows OV-2', async () => {
  const g = await world(), { w } = g;
  await g.rent(w.temple('a'), 10);                       // below the 30-day threshold
  await g.rent(w.temple('a'), 31, 'late-a');            // above it
  await g.rent(w.temple('a'), 100, 'late-b');           // above 3x the threshold: high
  await g.rent('syn-temple-c', 90, 'late-c');           // temple C has no active oversight module
  const r = await w.ok(g.scan(g.who.deputy), 200);
  assert.equal(r.raised, 2);
  assert.equal(r.skipped, 0);
  assert.equal((await w.ok(g.scan(g.who.commissioner), 200)).skipped, 1, 'temple C has no active module, so it is skipped and nothing is raised for it');
  const list = await g.flags(g.who.deputy);
  assert.equal(list.total, 2);
  assert.deepEqual(list.flags.map(f => f.severity).sort(), ['high', 'medium']);
  assert.ok(list.flags.every(f => f.kind === 'rent_overdue' && f.institution === w.temple('a')));
  // The executive officer of temple A is told once for each flag.
  const inbox = await w.ok(g.h.request('/v1/oversight/notifications', g.who.eoA), 200);
  assert.equal(inbox.notifications.filter((x: { kind: string }) => x.kind === 'flag_raised').length, 2);
  // A temple officer cannot run a scan; an auditor (read and export only) cannot either.
  assert.equal((await g.scan(g.who.eoA)).status, 403);
  assert.equal((await g.scan(g.who.auditor)).status, 403);
});

test('deduplication: a repeated or concurrent scan updates the one live flag; a closed flag is suppressed for the cooldown, then recurs with a link', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 45, 'dup');
  const [one, two] = await Promise.all([g.scan(g.who.deputy), g.scan(g.who.deputy)]);
  assert.ok([one.status, two.status].every(s => s === 200 || s === 409), one.text + two.text);
  await w.ok(g.scan(g.who.deputy), 200);
  let list = await g.flags(g.who.deputy);
  assert.equal(list.total, 1, 'one record is one flag');
  const flag = list.flags[0];
  const detail = await w.ok(h.request('/v1/oversight/flag?id=' + flag.id, g.who.deputy), 200);
  assert.ok(detail.flag.occurrences >= 2);
  assert.equal((await w.ok(h.request('/v1/oversight/notifications', g.who.eoA), 200)).notifications.length, 1, 'raised once, however often scanned');
  // Respond, then close as dismissed by a different officer; the condition persists, so the next scan is suppressed.
  await w.ok(g.respond(g.who.eoA, flag.id), 201);
  assert.equal((await h.request('/v1/oversight/flags/close', g.who.eoA, { flag: flag.id, outcome: 'resolved', note: 'Synthetic closure note' })).status, 403, 'a temple cannot close its own flag');
  await w.ok(h.request('/v1/oversight/flags/close', g.who.commissioner, { flag: flag.id, outcome: 'dismissed', note: 'Synthetic dismissal after review' }), 200);
  const again = await w.ok(g.scan(g.who.deputy), 200);
  assert.equal(again.suppressed, 1);
  assert.equal(again.raised, 0);
  assert.equal((await g.flags(g.who.deputy)).total, 1);
  await g.wait(15);
  await w.ok(g.scan(g.who.deputy), 200);
  list = await g.flags(g.who.deputy);
  assert.equal(list.total, 2);
  const fresh = list.flags.find(f => f.live)!;
  const recurrence = await w.ok(h.request('/v1/oversight/flag?id=' + fresh.id, g.who.deputy), 200);
  assert.equal(recurrence.flag.recurrenceOf, flag.id);
});

test('a cleared condition leaves the flag open for an officer to close (OV-5); with the option off it closes itself', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 45, 'clr');
  await w.ok(g.scan(g.who.deputy), 200);
  const flag = (await g.flags(g.who.deputy)).flags[0];
  await h.hospitalityStore.transact(async tx => { const d = (await tx.find('rentDemands', { institution: w.temple('a') }))[0]; await tx.update('rentDemands', d.id, { version: d.version }, { status: 'paid', receivedMinor: d.amountMinor, version: d.version + 1 } as never); });
  const r = await w.ok(g.scan(g.who.deputy), 200);
  assert.equal(r.cleared, 1);
  const detail = await w.ok(h.request('/v1/oversight/flag?id=' + flag.id, g.who.deputy), 200);
  assert.ok(detail.flag.clearedAt);
  assert.equal(detail.flag.live, true, 'still awaits an officer');
  // A cleared flag may be closed without a response.
  await w.ok(h.request('/v1/oversight/flags/close', g.who.commissioner, { flag: flag.id, outcome: 'resolved', note: 'Synthetic: the rent was paid and checked' }), 200);
  assert.equal((await g.flags(g.who.deputy, '?status=live')).total, 0);
});

test('escalation: silence moves a flag from the executive officer to district officers then state officers, each told once; manual escalation stops at the top', async () => {
  const g = await world({ c: false }), { w, h } = g;
  await g.rent(w.temple('a'), 40, 'esc');
  await w.ok(g.scan(g.who.deputy), 200);
  const flag = (await g.flags(g.who.deputy)).flags[0];
  assert.equal(flag.level, 0);
  await g.wait(3);
  const sweep = () => h.hospitality.oversight.sweep();
  assert.equal((await sweep()).escalated, 0, 'not due yet');
  await g.wait(5);                                          // 8 days after detection (OV-4: 7 days)
  assert.equal((await sweep()).escalated, 1);
  assert.equal((await sweep()).escalated, 0, 'a second sweep does not escalate again');
  assert.equal((await g.flags(g.who.deputy)).flags[0].level, 1);
  const inboxD = await w.ok(h.request('/v1/oversight/notifications', g.who.deputy), 200);
  assert.equal(inboxD.notifications.filter((x: { kind: string }) => x.kind === 'flag_escalated').length, 1);
  assert.equal((await w.ok(h.request('/v1/oversight/notifications', g.who.reader), 200)).notifications.filter((x: { kind: string }) => x.kind === 'flag_escalated').length, 0, 'state officers are not yet told');
  await g.wait(8);
  assert.equal((await sweep()).escalated, 1);
  assert.equal((await g.flags(g.who.commissioner)).flags[0].level, 2);
  assert.equal((await w.ok(h.request('/v1/oversight/notifications', g.who.commissioner), 200)).notifications.filter((x: { kind: string }) => x.kind === 'flag_escalated').length, 1);
  const top = await h.request('/v1/oversight/flags/escalate', g.who.commissioner, { flag: flag.id, note: 'Synthetic escalation note' });
  assert.equal(top.status, 409);
  // Evidence: the chain holds the raise and both escalations, as numbers and ids only.
  const detail = await w.ok(h.request('/v1/oversight/flag?id=' + flag.id, g.who.commissioner), 200);
  const actions = detail.lineage.map((e: { action: string }) => e.action);
  assert.ok(actions.includes('oversight.flag.raise'));
  assert.equal(detail.flag.escalations.length, 2);
  assert.ok(actions.filter((a: string) => a === 'oversight.flag.escalate').length >= 2);
});

test('a district officer escalates by hand; an officer of another district and a temple cannot', async () => {
  const g = await world({ c: true }), { w, h } = g;
  await g.rent(w.temple('a'), 40, 'man');
  await w.ok(g.scan(g.who.deputy), 200);
  const flag = (await g.flags(g.who.deputy)).flags[0];
  const body = { flag: flag.id, note: 'Synthetic: the executive officer is unreachable' };
  assert.equal((await h.request('/v1/oversight/flags/escalate', g.who.eoA, body)).status, 403);
  assert.equal((await h.request('/v1/oversight/flags/escalate', g.who.deputy2, body)).status, 403, 'a district-2 officer cannot touch a district-1 flag');
  assert.equal((await h.request('/v1/oversight/flags/escalate', g.who.deputy, { flag: flag.id })).status, 400, 'a note is required');
  assert.equal(await h.workCount(g.who.deputy, 'Escalated service flags'), 0);
  await w.ok(h.request('/v1/oversight/flags/escalate', g.who.deputy, body), 200);
  assert.equal(await h.workCount(g.who.deputy, 'Escalated service flags'), 1);
  assert.equal(await h.workCount(g.who.deputy2, 'Escalated service flags'), 0);
  assert.equal((await g.flags(g.who.deputy)).flags[0].level, 1);
});

test('response, return and closure: remediation steps must be verified before a flag closes; the closer is not the responder', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 50, 'clo');
  await w.ok(g.scan(g.who.deputy), 200);
  const flag = (await g.flags(g.who.deputy)).flags[0];
  assert.equal((await h.request('/v1/oversight/flags/close', g.who.commissioner, { flag: flag.id, outcome: 'resolved', note: 'Synthetic closure note' })).status, 409, 'flag_not_responded');
  assert.equal((await g.respond(g.who.eoA, flag.id, { text: 'short' })).status, 400);
  assert.equal((await g.respond(g.who.eoB, flag.id)).status, 403, 'another temple cannot answer');
  const answered = await w.ok(g.respond(g.who.eoA, flag.id, { remediation: 'Collect the arrears | 5\nIssue a receipt | 7' }), 201);
  assert.equal(answered.remediations.length, 2);
  assert.equal(answered.flag.status, 'responded');
  assert.equal((await g.respond(g.who.eoA, flag.id, { text: 'Synthetic different second answer.' })).status, 409, 'already responded');
  // Officers return the response; the temple answers again.
  await w.ok(h.request('/v1/oversight/flags/return', g.who.deputy, { flag: flag.id, note: 'Synthetic: state the amount collected' }), 200);
  assert.equal((await g.flags(g.who.deputy)).flags[0].status, 'open');
  await w.ok(g.respond(g.who.eoA, flag.id, { text: 'Synthetic second response with the amount collected.' }), 201);
  // Unverified steps hold the closure.
  const close = (who: string) => h.request('/v1/oversight/flags/close', who, { flag: flag.id, outcome: 'resolved', note: 'Synthetic closure after verification' });
  assert.equal((await close(g.who.commissioner)).status, 409, 'remediation_unverified');
  const detail = await w.ok(h.request('/v1/oversight/flag?id=' + flag.id, g.who.deputy), 200);
  for (const step of detail.remediations) await w.ok(h.request('/v1/oversight/remediations/report', g.who.eoA, { remediation: step.id, text: 'Synthetic report: step completed and documented.' }), 200);
  // An inspector verifies the steps in a follow-up visit.
  const choices = await w.ok(h.request('/v1/oversight/choices?flag=' + flag.id, g.who.deputy), 200);
  assert.ok(choices.inspectors.includes(demoOvSecondInspector));
  const visit = await w.ok(h.request('/v1/oversight/visits', g.who.deputy, { flag: flag.id, requestKey: w.next('v'), scheduledOn: w.today, inspector: demoOvSecondInspector, remediations: detail.remediations.map((r: { id: string }) => r.id) }), 201);
  assert.equal((await h.request('/v1/oversight/visits/record', g.who.otherInspector, { visit: visit.visit.id, outcome: 'satisfactory', note: 'Synthetic visit note: all steps seen', results: '' })).status, 403, 'only the named inspector records it');
  const results = detail.remediations.map((r: { id: string }) => `${r.id} | verified | Seen on site`).join('\n');
  await w.ok(h.request('/v1/oversight/visits/record', g.who.inspector, { visit: visit.visit.id, outcome: 'satisfactory', note: 'Synthetic visit note: all steps seen', results }), 200);
  assert.equal((await close(g.who.eoA)).status, 403, 'a temple cannot close');
  assert.equal((await close(g.who.auditor)).status, 403, 'an auditor cannot close');
  const closed = await w.ok(close(g.who.commissioner), 200);
  assert.equal(closed.flag.status, 'closed');
  assert.equal((await close(g.who.commissioner)).status, 200, 'a repeat is a replay');
  assert.equal((await g.flags(g.who.deputy, '?status=live')).total, 0);
});

test('an unsatisfactory visit reopens the step and escalates; a visit not recorded in time is missed and the officers are told', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 60, 'vis');
  await w.ok(g.scan(g.who.deputy), 200);
  const flag = (await g.flags(g.who.deputy)).flags[0];
  await w.ok(g.respond(g.who.eoA, flag.id, { remediation: 'Collect the arrears | 4' }), 201);
  const steps = (await w.ok(h.request('/v1/oversight/flag?id=' + flag.id, g.who.deputy), 200)).remediations as { id: string }[];
  await w.ok(h.request('/v1/oversight/remediations/report', g.who.eoA, { remediation: steps[0].id, text: 'Synthetic report: collected and receipted.' }), 200);
  const book = (on: string) => h.request('/v1/oversight/visits', g.who.deputy, { flag: flag.id, requestKey: w.next('v'), scheduledOn: on, inspector: demoOvSecondInspector, remediations: steps.map(s => s.id) });
  assert.equal((await book(addDays(w.today, -1))).status, 400, 'not in the past');
  assert.equal((await book(addDays(w.today, 400))).status, 400, 'not beyond the lead time');
  const first = await w.ok(book(addDays(w.today, 1)), 201);
  assert.equal((await h.request('/v1/oversight/visits/record', g.who.inspector, { visit: first.visit.id, outcome: 'satisfactory', note: 'Synthetic early visit note', results: '' })).status, 400, 'not before the date');
  await g.wait(1);
  await w.ok(h.request('/v1/oversight/visits/record', g.who.inspector, { visit: first.visit.id, outcome: 'unsatisfactory', note: 'Synthetic visit note: arrears not collected', results: `${steps[0].id} | returned | No receipt seen` }), 200);
  const after = await w.ok(h.request('/v1/oversight/flag?id=' + flag.id, g.who.deputy), 200);
  assert.equal(after.flag.level, 1, 'OV-7: an unsatisfactory visit escalates');
  assert.equal(after.flag.status, 'open');
  assert.equal(after.remediations[0].status, 'open');
  // A second visit that is never recorded.
  const second = await w.ok(book(addDays(w.today, 2)), 201);
  await g.wait(7);
  const swept = await h.hospitality.oversight.sweep();
  assert.ok(swept.missed >= 1);
  assert.equal((await w.ok(h.request('/v1/oversight/visit?id=' + second.visit.id, g.who.inspector), 200)).visit.status, 'missed');
});

test('scope: aggregate counts, drill-down records and single records follow the officer\'s district; drill-down equals the dashboard', async () => {
  const g = await world({ c: true }), { w, h } = g;
  await g.rent(w.temple('a'), 40, 'sa'); await g.rent(w.temple('b'), 40, 'sb'); await g.rent(w.temple('b'), 120, 'sb2'); await g.rent(C, 40, 'sc'); await g.rent(C, 60, 'sc2');
  await w.ok(g.scan(g.who.commissioner), 200);
  const state = await dashOf(g, g.who.commissioner), d1 = await dashOf(g, g.who.deputy), d2 = await dashOf(g, g.who.deputy2), reader = await dashOf(g, g.who.reader);
  assert.equal(state.totals.live, 5);
  assert.equal(d1.totals.live, 3);
  assert.equal(d2.totals.live, 2);
  assert.equal(reader.totals.live, 5);
  assert.deepEqual(state.byDistrict.map((x: { jurisdiction: string; live: number }) => [x.jurisdiction, x.live]), [['syn-dist-1', 3], ['syn-dist-2', 2]]);
  assert.deepEqual(d1.byDistrict, [], 'a district officer sees no other district, not even as zero');
  assert.ok(d1.byTemple.every((t: { jurisdiction: string }) => t.jurisdiction === 'syn-dist-1'));
  assert.ok(d2.byTemple.every((t: { jurisdiction: string }) => t.jurisdiction === 'syn-dist-2'));
  for (const [who, expected] of [[g.who.commissioner, 5], [g.who.deputy, 3], [g.who.deputy2, 2]] as const) {
    const list = await g.flags(who, '?status=live');
    assert.equal(list.total, expected, 'drill-down counts match the dashboard');
  }
  assert.equal((await g.flags(g.who.deputy, '?district=syn-dist-2')).total, 0, 'a filter cannot widen the scope');
  const other = (await g.flags(g.who.deputy2)).flags[0];
  const mine = (await g.flags(g.who.deputy)).flags.find(f => f.institution === w.temple('a'))!;
  assert.equal((await h.request('/v1/oversight/flag?id=' + other.id, g.who.deputy)).status, 403);
  assert.equal((await h.request('/v1/oversight/flag?id=' + mine.id, g.who.deputy2)).status, 403);
  assert.equal((await h.request('/v1/oversight/flag?id=' + mine.id, g.who.eoB)).status, 403, 'another temple cannot read the flag');
  assert.equal((await h.request('/v1/oversight/flag?id=' + mine.id, g.who.reader)).status, 200);
  // A temple sees only its own flags and cannot reach the dashboard.
  assert.ok((await g.flags(g.who.eoB)).flags.every(f => f.institution === w.temple('b')));
  assert.equal((await h.request('/v1/oversight/dashboard', g.who.eoB)).status, 403);
  assert.equal((await h.request('/v1/oversight', g.who.deputy)).status, 403, 'the temple board is not for officers');
  // Scans and actions stay inside the district.
  assert.equal((await g.scan(g.who.deputy, C)).status, 403);
  assert.equal((await h.request('/v1/oversight/flags/acknowledge', g.who.deputy, { flag: other.id, note: 'Synthetic acknowledgement' })).status, 403);
  // A read-only state officer cannot act.
  assert.equal((await h.request('/v1/oversight/flags/acknowledge', g.who.reader, { flag: mine.id, note: 'Synthetic acknowledgement' })).status, 403);
  // The temple's flag detail masks the officers' names.
  const masked = await w.ok(h.request('/v1/oversight/flag?id=' + (await g.flags(g.who.eoA)).flags[0].id, g.who.eoA), 200);
  assert.equal(masked.viewer, 'temple');
  assert.ok(!JSON.stringify(masked).includes(demoOvDeputy));
});
async function dashOf(g: Awaited<ReturnType<typeof world>>, who: string) { return g.dash(who); }

test('controlled exports: one district at a time, an independent approver, a requester-only download that expires, is limited and checksummed, and holds in-district rows only', async () => {
  const g = await world({ c: true }), { w, h } = g;
  await g.rent(w.temple('a'), 40, 'xa'); await g.rent(w.temple('b'), 50, 'xb'); await g.rent(C, 60, 'xc');
  await w.ok(g.scan(g.who.commissioner), 200);
  const request = (who: string, extra: Record<string, unknown> = {}) => h.request('/v1/oversight/exports', who, { requestKey: w.next('x'), kind: 'flags', purpose: 'Synthetic audit of overdue rent flags', ...extra });
  assert.equal((await request(g.who.eoA)).status, 403, 'a temple cannot request');
  assert.equal((await request(g.who.reader)).status, 403, 'a read-only officer cannot request');
  assert.equal((await request(g.who.commissioner)).status, 400, 'a state officer must name one district');
  assert.equal((await request(g.who.deputy, { jurisdiction: 'syn-dist-2' })).status, 403);
  assert.equal((await request(g.who.deputy, { temple: C })).status, 400, 'temple_out_of_scope');
  assert.equal((await request(g.who.deputy, { kind: 'everything' })).status, 400);
  assert.equal((await request(g.who.deputy, { purpose: 'short' })).status, 400);
  const x = (await w.ok(request(g.who.auditor), 201)).export;
  assert.equal(x.status, 'requested');
  const decide = (who: string, id = x.id, outcome = 'approved') => h.request('/v1/oversight/exports/decide', who, { export: id, outcome, note: 'Synthetic decision note' });
  assert.equal((await decide(g.who.auditor)).status, 403, 'the requester cannot approve');
  assert.equal((await decide(g.who.deputy2)).status, 403, 'an approver of another district cannot approve');
  assert.equal((await h.request('/v1/oversight/exports/download?id=' + x.id, g.who.auditor)).status, 409, 'not approved yet');
  await w.ok(decide(g.who.deputy), 200);
  assert.equal((await h.request('/v1/oversight/exports/download?id=' + x.id, g.who.deputy)).status, 403, 'only the requester downloads');
  const first = await h.request('/v1/oversight/exports/download?id=' + x.id, g.who.auditor);
  assert.equal(first.status, 200, first.text);
  const lines = first.text.trim().split('\n');
  assert.equal(lines.length - 1, 2, 'the two district-1 flags only');
  assert.ok(!first.text.includes(C) && !first.text.includes('SYN/RD/xc'));
  assert.ok(!first.text.includes(demoOvDeputy) && !first.text.includes(demoLogin), 'actors are not in the file by default');
  const second = await h.request('/v1/oversight/exports/download?id=' + x.id, g.who.auditor);
  assert.equal(second.text, first.text, 'the same file each time');
  assert.equal((await h.request('/v1/oversight/exports/download?id=' + x.id, g.who.auditor)).status, 409, 'download limit');
  const detail = await w.ok(h.request('/v1/oversight/export?id=' + x.id, g.who.auditor), 200);
  assert.match(detail.export.generated.sha256, /^[0-9a-f]{64}$/);
  assert.equal(detail.export.downloads.length, 2);
  // Expiry and revocation.
  const y = (await w.ok(request(g.who.auditor, { kind: 'remediations' }), 201)).export;
  await w.ok(decide(g.who.deputy, y.id), 200);
  await w.ok(h.request('/v1/oversight/exports/revoke', g.who.deputy, { export: y.id, note: 'Synthetic revocation' }), 200);
  assert.equal((await h.request('/v1/oversight/exports/download?id=' + y.id, g.who.auditor)).status, 409, 'revoked');
  const z = (await w.ok(request(g.who.auditor, { kind: 'evidence' }), 201)).export;
  await w.ok(decide(g.who.deputy, z.id), 200);
  await g.wait(3);
  assert.equal((await h.request('/v1/oversight/exports/download?id=' + z.id, g.who.auditor)).status, 409, 'expired after 48 hours');
  // Another requester cannot see the request.
  assert.equal((await h.request('/v1/oversight/export?id=' + x.id, g.who.deputy2)).status, 403);
  // Replays.
  const key = w.next('x');
  const a = await w.ok(h.request('/v1/oversight/exports', g.who.auditor, { requestKey: key, kind: 'flags', purpose: 'Synthetic audit of overdue rent flags' }), 201);
  const b = await w.ok(h.request('/v1/oversight/exports', g.who.auditor, { requestKey: key, kind: 'flags', purpose: 'Synthetic audit of overdue rent flags' }), 200);
  assert.equal(a.export.id, b.export.id);
});

test('configurable rules: a synthetic approved fixture changes what a scan flags; a bad parameter is refused; a rule needs a second reviewer and a third decider', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 20, 'cfg');
  assert.equal((await w.ok(g.scan(g.who.deputy), 200)).raised, 0, 'below the default 30 days');
  const proposer = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state'); w.minute();
  const reviewer = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1'); w.minute();
  const decider = await h.signIn(demoLogin, 'registry-approver@state'); w.minute();
  const propose = (parameters: Record<string, unknown>) => h.request('/v1/hospitality/rules/propose', proposer, { rule: 'OV-1', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture: flag rent unpaid for 15 days', parameters, reason: 'Synthetic proposal' });
  assert.equal((await propose({ rentOverdueDays: 0 })).status, 400, 'out of range');
  assert.equal((await propose({ nonsense: 3 })).status, 400, 'unknown parameter');
  const v = (await w.ok(propose({ rentOverdueDays: 15 }))).version;
  await w.ok(h.request('/v1/hospitality/rules/review', reviewer, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  assert.equal((await h.request('/v1/hospitality/rules/decide', reviewer, { version: v.id, outcome: 'approved', orderReference: 'SYN-OV-1', orderDate: w.today, authority: 'Synthetic (fixture)', note: 'Reviewer deciding' })).status, 403);
  await w.ok(h.request('/v1/hospitality/rules/decide', decider, { version: v.id, outcome: 'approved', orderReference: 'SYN-OV-1', orderDate: w.today, authority: 'Synthetic department (fixture)', note: 'Synthetic recorded decision' }), 200);
  const r = await w.ok(g.scan(g.who.deputy), 200);
  assert.equal(r.raised, 1, 'the 15-day fixture now flags a 20-day-old demand');
  const flag = (await g.flags(g.who.deputy)).flags[0];
  const detail = await w.ok(h.request('/v1/oversight/flag?id=' + flag.id, g.who.deputy), 200);
  assert.equal(detail.flag.facts.daysPastDue, 20);
  // The fixture is synthetic, so it does not make the district production ready.
  assert.equal(oversightSettings([], true).productionReady, false);
});

test('policy: defaults are provisional and non-production; production readiness needs every OV rule approved', async () => {
  const dev = oversightSettings([], false);
  assert.equal(dev.settings.rentOverdueDays, oversightDefaults.rentOverdueDays);
  assert.equal(dev.productionReady, false);
  assert.ok(dev.missing.length >= 10, 'every OV rule is pending');
  const prod = oversightSettings([], true);
  assert.equal(prod.productionReady, false);
  assert.ok(prod.missing.includes('OV-1') && prod.missing.includes('OV-10'));
});

test('evidence: events carry numbers and ids, never free text; the lineage reads in order', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 70, 'evi');
  await w.ok(g.scan(g.who.deputy), 200);
  const flag = (await g.flags(g.who.deputy)).flags[0];
  const secret = 'Synthetic phrase zebra-quartz-77 should be shortened';
  await w.ok(g.respond(g.who.eoA, flag.id, { text: secret + ' ' + 'x'.repeat(600) }), 201);
  const events = (await h.events()).filter((e: { action?: string }) => String(e.action).startsWith('oversight.'));
  assert.ok(events.length >= 3);
  const text = JSON.stringify(events);
  assert.ok(!text.includes('zebra-quartz-77') && !text.includes('xxxxxxxx'), 'free text is kept out of the chain');
  assert.ok(events.some(e => (e.detail as Record<string, unknown> | undefined)?.responseChars === secret.length + 1 + 600), 'only its length is recorded');
  const detail = await w.ok(h.request('/v1/oversight/flag?id=' + flag.id, g.who.deputy), 200);
  const order = detail.lineage.map((e: { at: string }) => e.at);
  assert.deepEqual([...order].sort(), order);
});

test('pages: the temple and Ministry pages render with the right drawers and nothing out of scope', async () => {
  const g = await world({ c: true }), { w, h } = g;
  await g.rent(w.temple('a'), 40, 'pg'); await g.rent(C, 40, 'pgc');
  await w.ok(g.scan(g.who.commissioner), 200);
  const flag = (await g.flags(g.who.deputy)).flags[0];
  const temple = await h.request('/temple/oversight', g.who.eoA);
  assert.equal(temple.status, 200, temple.text.slice(0, 200));
  assert.match(temple.text, new RegExp(flag.number.replaceAll('/', '\\/')));
  const drawer = await h.request('/temple/oversight/flags/' + flag.id, g.who.eoA);
  assert.equal(drawer.status, 200);
  assert.match(drawer.text, /Respond|response/i);
  const ministry = await h.request('/ministry/oversight', g.who.deputy);
  assert.equal(ministry.status, 200, ministry.text.slice(0, 200));
  assert.ok(!ministry.text.includes('SYN/RD/pgc'));
  assert.ok([403, 404].includes((await h.request('/ministry/oversight', g.who.eoA)).status));
  assert.ok([403, 404].includes((await h.request('/temple/oversight', g.who.deputy)).status));
  const exports = await h.request('/ministry/oversight/exports', g.who.auditor);
  assert.equal(exports.status, 200);
});

test('production gate: with rules not departmentally approved, activation, responses and exports are refused as oversight_rules_pending', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 50, 'prod');
  await w.ok(g.scan(g.who.deputy), 200);
  const flag = (await g.flags(g.who.deputy)).flags[0];
  const prod = makeHospitalityServices(h.hospitalityStore, h.access, { clock: h.clock, registry: h.registryStore, production: true });
  const token = (cookie: string) => cookie.split('=')[1];
  const refusal = (e: Error) => e.message === 'oversight_rules_pending';
  // Activation of a further temple is refused at approval, as for the other modules.
  const change = await prod.accommodation.core.proposeModule(token(w.operator), { temple: w.temple('b'), module: 'oversight', state: 'suspended', reason: 'Production check' });
  assert.ok(change.id);
  const c2 = await prod.accommodation.core.proposeModule(token(w.operator), { temple: C, module: 'oversight', state: 'active', reason: 'Production check' });
  await assert.rejects(prod.accommodation.core.decideModule(token(w.approverDist2), { change: c2.id, decision: 'approve', reason: 'Production check' }), refusal);
  await assert.rejects(prod.oversight.respond(token(g.who.eoA), { flag: flag.id, requestKey: w.next('rs'), text: 'Synthetic response in production.' }), refusal);
  await assert.rejects(prod.oversightExports.request(token(g.who.auditor), { requestKey: w.next('x'), kind: 'flags', purpose: 'Synthetic production export' }), refusal);
  assert.ok((await h.events()).some(e => e.action === 'oversight.flag.respond' && e.outcome === 'denied' && e.reason === 'oversight_rules_pending'));
});

test('rule triggering across signals: audit findings, directions and committee terms from the governance records are flagged by their own thresholds', async () => {
  const g = await world(), { w, h } = g;
  const A = w.temple('a'), base = { institution: A, jurisdiction: 'syn-dist-1', stateScope: 'syn-state', version: 1, history: [], synthetic: true };
  const ago = (n: number) => addDays(w.today, -n);
  await h.hospitalityStore.transact(async tx => {
    await tx.insert('govFindings', { ...base, id: randomUUID(), number: 'SYN/FND/1', seq: 1, source: 'audit', category: 'cash-and-bank', severity: 'serious', text: 'Synthetic', raisedBy: 'x', raisedRole: 'auditor', raisedAt: new Date().toISOString(),
      dueOn: ago(9), status: 'open', responses: [], returns: [] } as never);
    await tx.insert('govFindings', { ...base, id: randomUUID(), number: 'SYN/FND/2', seq: 2, source: 'audit', category: 'receipts', severity: 'minor', text: 'Synthetic', raisedBy: 'x', raisedRole: 'auditor', raisedAt: new Date().toISOString(),
      dueOn: ago(3), status: 'open', responses: [], returns: [] } as never);   // below the 7-day threshold
    await tx.insert('govDirections', { ...base, id: randomUUID(), number: 'SYN/DIR/1', docket: 'd1', source: 'court-order', sourceId: 's1', sourceNumber: 'SYN/CO/1', text: 'Synthetic', owner: 'temple', dueOn: ago(5), status: 'open',
      pausedDays: 0, reports: [], verifications: [], escalation: 0 } as never);
    await tx.insert('govDirections', { ...base, id: randomUUID(), number: 'SYN/DIR/2', docket: 'd2', source: 'court-order', sourceId: 's2', sourceNumber: 'SYN/CO/2', text: 'Synthetic', owner: 'temple', dueOn: ago(30), status: 'open',
      pausedDays: 0, paused: { since: ago(20), by: 'x', orderRef: 'stay' }, reports: [], verifications: [], escalation: 0 } as never);   // stayed: not flagged
    await tx.insert('govCommittees', { ...base, id: randomUUID(), number: 'SYN/COM/1', kind: 'managing', docket: 'd3', termFrom: ago(400), termTo: ago(20), members: [], status: 'expired',
      constitutedBy: { caseId: 'c', caseNumber: 'SYN/CASE/1', orderNumber: 'SYN/GO/1' }, createdAt: new Date().toISOString() } as never);
  });
  const r = await w.ok(g.scan(g.who.deputy), 200);
  assert.equal(r.raised, 3);
  const list = await g.flags(g.who.deputy);
  assert.deepEqual(list.flags.map(f => f.kind).sort(), ['committee_expired', 'direction_overdue', 'finding_overdue']);
  assert.equal(list.flags.find(f => f.kind === 'finding_overdue')!.severity, 'high', 'OV-2: a serious finding is high whatever its age');
  assert.equal((await g.flags(g.who.deputy, '?kind=direction_overdue')).total, 1);
  // The signal list is configurable: with a synthetic fixture limiting the kinds, the committee flag is cleared at the next scan.
  const proposer = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state'); w.minute();
  const reviewer = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1'); w.minute();
  const decider = await h.signIn(demoLogin, 'registry-approver@state'); w.minute();
  const v = (await w.ok(h.request('/v1/hospitality/rules/propose', proposer, { rule: 'OV-1', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture: only findings and directions', parameters: { flagKinds: 'finding_overdue,direction_overdue' }, reason: 'Synthetic proposal' }))).version;
  await w.ok(h.request('/v1/hospitality/rules/review', reviewer, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  await w.ok(h.request('/v1/hospitality/rules/decide', decider, { version: v.id, outcome: 'approved', orderReference: 'SYN-OV-1', orderDate: w.today, authority: 'Synthetic department (fixture)', note: 'Synthetic recorded decision' }), 200);
  const again = await w.ok(g.scan(g.who.deputy), 200);
  assert.equal(again.cleared, 1);
  assert.equal((await g.flags(g.who.deputy, '?cleared=yes')).total, 1);
});
