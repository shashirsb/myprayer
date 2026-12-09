// M18-01 (dashboard counts drill into exactly the records they count; evidence chain verified on each flag read) and M18-02 (sealed monthly packs
// with independent release and supersession, public disclosures with suppression, privileged oversight access review). Pre-GCP batch 7.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoGovCommissioner, demoLogin, demoOvAssistant, demoOvAuditor, demoOvDeputy, demoOvSecondDeputy, demoOvStateReader } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { addDays } from '../src/hospitality-core.ts';

async function world() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], oversight: ['a', 'b'] } });
  const h = w.h;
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
    eoA: await sign(demoLogin, 'executive-officer@temple-a'),
  });
  let who = await refresh();
  let n = 0;
  const rent = (temple: string, late: number, tag = String(++n)) => h.hospitalityStore.transact(async tx => {
    await tx.insert('rentDemands', { id: randomUUID(), institution: temple, number: 'SYN/RD/' + tag, seq: n, requestKey: 'rent-key-' + tag.padStart(6, '0'), leaseId: 'lease-' + tag, leaseNumber: 'L-' + tag, propertyId: 'p-' + tag,
      propertyNumber: 'P-' + tag, period: '2026-12', dueOn: addDays(w.today, -late), amountMinor: 500000, receivedMinor: 0, receiptIds: [], status: 'open', raisedBy: 'synthetic', raisedAt: new Date(h.clock()).toISOString(), version: 1, synthetic: true } as never);
  });
  const wait = async (days: number) => { h.advance(days * 86_400_000); h.resetSessions(); who = await refresh(); return who; };
  const get = async (url: string, cookie: string, status = 200) => (await w.ok(h.request(url, cookie), status)) as Record<string, any>;
  const post = (url: string, cookie: string, body: Record<string, unknown>) => h.request(url, cookie, body);
  return { w, h, rent, wait, get, post, get who() { return who; } };
}

test('M18-01: every dashboard count drills into exactly the flags it counts; the flag page shows the verified evidence chain', async () => {
  const g = await world(), { w, h } = g;
  for (const late of [40, 45, 120, 200]) await g.rent(w.temple('a'), late);
  await g.rent(w.temple('b'), 60);
  await w.ok(h.request('/v1/oversight/scan', g.who.deputy, {}), 200);
  await g.wait(9);                                                     // past the response window: OV-4 escalates, all are overdue
  await h.hospitality.oversight.sweep();
  await w.ok(h.request('/v1/oversight/scan', g.who.deputy, {}), 200);
  await g.rent(w.temple('a'), 35);
  await w.ok(h.request('/v1/oversight/scan', g.who.deputy, {}), 200);  // a newer flag: different age bucket and week
  for (const who of [g.who.deputy, g.who.commissioner]) {
    const d = await g.get('/v1/oversight/dashboard', who);
    const total = async (q: string) => (await g.get('/v1/oversight/flags?' + q, who)).total as number;
    assert.ok(d.totals.escalated > 0 && d.totals.overdueResponses > 0, 'the fixture has escalated and overdue flags');
    assert.equal(await total('status=live&escalated=yes'), d.totals.escalated);
    assert.equal(await total('status=live&overdue=yes'), d.totals.overdueResponses);
    assert.equal(await total('status=overdue'), d.totals.overdueResponses);
    assert.equal(await total('status=live&severity=high'), d.totals.high);
    for (const k of d.byKind) { assert.equal(await total(`status=live&kind=${k.kind}`), k.live); assert.equal(await total(`status=live&severity=high&kind=${k.kind}`), k.high); }
    for (const l of d.byLevel) assert.equal(await total(`status=live&level=${l.level}`), l.live);
    for (const a of d.aging) assert.equal(await total(`status=live&age=${encodeURIComponent(a.bucket)}`), a.live, 'aging ' + a.bucket);
    assert.ok(d.aging.filter((a: { live: number }) => a.live).length >= 2, 'two age buckets in use');
    for (const t of d.trend) assert.equal(await total(`week=${t.week}`), t.raised, 'week ' + t.week);
    for (const t of d.byTemple) { assert.equal(await total(`temple=${t.id}&status=live`), t.live); assert.equal(await total(`temple=${t.id}&status=live&overdue=yes`), t.overdueResponses); assert.equal(await total(`temple=${t.id}&status=open`), t.live - t.responded); }
    for (const x of d.byDistrict) { assert.equal(await total(`district=${x.jurisdiction}&status=live&escalated=yes`), x.escalated); assert.equal(await total(`district=${x.jurisdiction}&status=live&severity=high`), x.high); }
  }
  assert.equal((await h.request('/v1/oversight/flags?age=9-99', g.who.deputy)).status, 400);
  // The page links each count to its drill-down.
  const page = (await h.request('/ministry/oversight', g.who.deputy)).text;
  assert.match(page, /data-total="escalated" href="[^"]*escalated=yes/);
  assert.match(page, /data-total="overdue" href="[^"]*overdue=yes/);
  assert.match(page, /data-age="31\+" href="[^"]*age=31%2B/);
  assert.match(page, /data-week="\d{4}-\d{2}-\d{2}" href="[^"]*week=/);
  // Evidence: the flag's lineage is shown with the chain verified.
  const flag = (await g.get('/v1/oversight/flags?status=live', g.who.deputy)).flags[0];
  const detail = await g.get('/v1/oversight/flag?id=' + flag.id, g.who.deputy);
  assert.equal(detail.integrity.verified, true);
  assert.ok(detail.lineage.length >= 1 && detail.integrity.events === detail.lineage.length);
  assert.match((await h.request('/ministry/oversight/flags/' + flag.id, g.who.deputy)).text, /data-evidence-integrity="verified"/);
});

test('M18-02: a monthly pack is sealed, released by another officer, verified against the records, and superseded with a reason', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 40); await g.rent(w.temple('a'), 50); await g.rent(w.temple('b'), 60);
  await w.ok(h.request('/v1/oversight/scan', g.who.deputy, {}), 200);
  // January has not ended.
  const early = await g.post('/v1/oversight/packs', g.who.assistant, { month: '2027-01', requestKey: w.next('pk') });
  assert.equal(early.status, 409); assert.equal(early.json().error, 'month_not_ended');
  await g.wait(25);                                                     // 2027-02-04
  const key = w.next('pk');
  const prepared = await w.ok(g.post('/v1/oversight/packs', g.who.assistant, { month: '2027-01', requestKey: key }), 201);
  const pack = prepared.pack;
  assert.equal(pack.status, 'prepared'); assert.equal(pack.scopeJurisdiction, 'syn-dist-1');
  assert.equal(pack.figures.flags.raised, 3, 'three flags in district 1 (temples A and B) in January'); assert.equal(pack.figures.flags.liveAtEnd, 3);
  assert.ok(!JSON.stringify(pack.figures).includes(demoOvDeputy), 'no people in a pack');
  assert.match(pack.sha256, /^[0-9a-f]{64}$/);
  assert.equal((await w.ok(g.post('/v1/oversight/packs', g.who.assistant, { month: '2027-01', requestKey: key }), 200)).replayed, true);
  const again = await g.post('/v1/oversight/packs', g.who.deputy, { month: '2027-01', requestKey: w.next('pk') });
  assert.equal(again.status, 409); assert.equal(again.json().error, 'pack_in_preparation');
  // RBAC: the assistant cannot release; the other district cannot read; a temple cannot read.
  assert.equal((await g.post('/v1/oversight/packs/decide', g.who.assistant, { pack: pack.id, outcome: 'approved', note: 'Synthetic release' })).status, 403);
  assert.equal((await h.request('/v1/oversight/pack?id=' + pack.id, g.who.deputy2)).status, 403);
  assert.equal((await h.request('/v1/oversight/pack?id=' + pack.id, g.who.eoA)).status, 403);
  const released = await w.ok(g.post('/v1/oversight/packs/decide', g.who.deputy, { pack: pack.id, outcome: 'approved', note: 'Synthetic release' }), 200);
  assert.equal(released.pack.status, 'released');
  const read = await g.get('/v1/oversight/pack?id=' + pack.id, g.who.reader);
  assert.deepEqual(read.integrity, { sealed: true, sha256: pack.sha256, drift: [] });
  // A late, back-dated record: the released pack does not change, and the check names the figures that now differ.
  await h.hospitalityStore.transact(async tx => { const [f] = await tx.find('ovFlags', { institution: w.temple('a') }); await tx.insert('ovFlags', { ...f, id: randomUUID(), number: f.number + '-late', dedupeKey: f.dedupeKey + '-late', detectedOn: '2027-01-20', closure: undefined, live: true } as never); });
  const drift = await g.get('/v1/oversight/pack?id=' + pack.id, g.who.deputy);
  assert.equal(drift.integrity.sealed, true); assert.ok(drift.integrity.drift.includes('flags.raised'));
  assert.equal(drift.pack.figures.flags.raised, 3, 'the released figures stay as sealed');
  // A second pack for the month without superseding is refused; a corrected pack needs a reason and an independent release.
  const dup = await g.post('/v1/oversight/packs', g.who.assistant, { month: '2027-01', requestKey: w.next('pk') });
  assert.equal(dup.status, 409); assert.equal(dup.json().error, 'pack_exists');
  assert.equal((await g.post('/v1/oversight/packs', g.who.deputy, { month: '2027-01', supersedes: pack.id, requestKey: w.next('pk') })).json().error, 'reason_required');
  const corrected = (await w.ok(g.post('/v1/oversight/packs', g.who.deputy, { month: '2027-01', supersedes: pack.id, reason: 'A flag raised on 20 January was recorded late.', requestKey: w.next('pk') }), 201)).pack;
  assert.equal(corrected.figures.flags.raised, 4);
  const self = await g.post('/v1/oversight/packs/decide', g.who.deputy, { pack: corrected.id, outcome: 'approved', note: 'Synthetic release' });
  assert.equal(self.status, 403); assert.equal(self.json().error, 'approver_not_independent');
  await w.ok(g.post('/v1/oversight/packs/decide', g.who.secondDeputy, { pack: corrected.id, outcome: 'approved', note: 'Synthetic release of the correction' }), 200);
  const all = await g.get('/v1/oversight/packs', g.who.deputy);
  assert.deepEqual(all.packs.map((p: { number: string; status: string }) => p.status).sort(), ['released', 'superseded']);
  assert.equal(all.packs.find((p: { id: string }) => p.id === pack.id).supersededBy, corrected.id);
  // Audit: the release names numbers and the checksum, never the note.
  const ev = (await h.events()).filter(e => e.action === 'oversight.pack.release');
  assert.equal(ev.length, 2); assert.ok(ev.every(e => !JSON.stringify(e).includes('Synthetic release')));
  assert.ok((await h.events()).some(e => e.action === 'oversight.pack.decide' && e.outcome === 'denied' && e.reason === 'approver_not_independent'));
  // Page.
  const html = (await h.request('/ministry/oversight/packs/' + corrected.id, g.who.deputy)).text;
  assert.match(html, /data-pack-integrity="sealed:0"/);
});

test('M18-02: a public disclosure comes only from a released pack, suppresses small counts, needs an independent approval and can be withdrawn', async () => {
  const g = await world(), { w, h } = g;
  for (let i = 0; i < 6; i++) await g.rent(w.temple('a'), 40 + i);
  await g.rent(w.temple('b'), 200); await g.rent(w.temple('b'), 210);
  await w.ok(h.request('/v1/oversight/scan', g.who.deputy, {}), 200);
  await g.wait(25);
  const pack = (await w.ok(g.post('/v1/oversight/packs', g.who.assistant, { month: '2027-01', requestKey: w.next('pk') }), 201)).pack;
  const early = await g.post('/v1/oversight/disclosures', g.who.assistant, { pack: pack.id, requestKey: w.next('ds') });
  assert.equal(early.status, 409); assert.equal(early.json().error, 'pack_not_released');
  await w.ok(g.post('/v1/oversight/packs/decide', g.who.deputy, { pack: pack.id, outcome: 'approved', note: 'Synthetic release' }), 200);
  const d = (await w.ok(g.post('/v1/oversight/disclosures', g.who.assistant, { pack: pack.id, requestKey: w.next('ds') }), 201)).disclosure;
  assert.equal(d.status, 'drafted');
  assert.equal(d.figures.figures.flags.raised, 8, 'eight is above the threshold');
  assert.equal(d.figures.figures.flags.closed, 0, 'zero stays zero');
  assert.ok(d.suppressed > 0); assert.equal(d.figures.figures.flags.escalations, 0);
  assert.ok(!('exports' in d.figures.figures) && !('temples' in d.figures.figures), 'exports and per-temple counts are not disclosed by default');
  assert.ok(JSON.stringify(d.figures).includes('"<5"'));
  // Not public before approval.
  assert.equal((await h.request('/oversight-disclosures/' + d.id, '')).status, 404);
  assert.equal((await g.post('/v1/oversight/disclosures/decide', g.who.assistant, { disclosure: d.id, outcome: 'approved', note: 'Synthetic publish' })).status, 403);
  assert.equal((await h.request('/v1/oversight/disclosure?id=' + d.id, g.who.eoA)).status, 403);
  await w.ok(g.post('/v1/oversight/disclosures/decide', g.who.deputy, { disclosure: d.id, outcome: 'approved', note: 'Synthetic publish' }), 200);
  const pub = await h.request('/oversight-disclosures/' + d.id, '');
  assert.equal(pub.status, 200); assert.match(pub.text, /data-public-disclosure="published"/); assert.ok(!pub.text.includes(demoOvAssistant));
  const json = JSON.parse((await h.request('/v1/public/oversight-disclosures/' + d.id, '')).text);
  assert.equal(json.status, 'published'); assert.equal(json.figures.figures.flags.raised, 8);
  assert.equal((await g.post('/v1/oversight/disclosures/withdraw', g.who.deputy2, { disclosure: d.id, note: 'Synthetic withdrawal from another district' })).status, 403);
  await w.ok(g.post('/v1/oversight/disclosures/withdraw', g.who.assistant, { disclosure: d.id, note: 'Synthetic withdrawal: figures under correction.' }), 200);
  assert.match((await h.request('/oversight-disclosures/' + d.id, '')).text, /data-public-disclosure="withdrawn"/);
  assert.ok((await h.events()).some(e => e.action === 'oversight.disclosure.publish'));
});

test('M18-02: the privileged access review lists every oversight privilege in the district with its use and findings; no one reviews themselves', async () => {
  const g = await world(), { w, h } = g;
  await g.rent(w.temple('a'), 40);
  await w.ok(h.request('/v1/oversight/scan', g.who.deputy, {}), 200);
  // Three exports by the auditor, each approved by the deputy: repeated approvals of one requester.
  for (let i = 0; i < 3; i++) {
    const x = (await w.ok(g.post('/v1/oversight/exports', g.who.auditor, { kind: 'flags', purpose: 'Synthetic audit sample export', requestKey: w.next('ex') }), 201)).export;
    await w.ok(g.post('/v1/oversight/exports/decide', g.who.deputy, { export: x.id, outcome: 'approved', note: 'Synthetic approval' }), 200);
  }
  assert.equal((await g.post('/v1/oversight/access-reviews', g.who.eoA, { requestKey: w.next('rv') })).status, 403);
  assert.equal((await g.post('/v1/oversight/access-reviews', g.who.reader, { requestKey: w.next('rv'), jurisdiction: 'syn-dist-1' })).status, 403, 'a read-only officer cannot review');
  const review = (await w.ok(g.post('/v1/oversight/access-reviews', g.who.auditor, { requestKey: w.next('rv') }), 201)).review;
  const by = (p: string) => review.items.find((i: { personId: string }) => i.personId === p);
  assert.ok(by(demoOvDeputy) && by(demoOvSecondDeputy) && by(demoOvAssistant) && by(demoOvAuditor) && by(demoGovCommissioner), 'district and state holders are listed');
  assert.ok(!by(demoOvStateReader), 'a reader holds no oversight privilege');
  assert.equal(by(demoOvDeputy).usage.exportsApproved, 3);
  assert.ok(by(demoOvDeputy).findings.includes('repeated_approvals_of_one_requester'));
  assert.ok(by(demoOvDeputy).roles.every((r: string) => r.endsWith('@syn-dist-1')), 'the deputy\'s district-2 office is not in this review');
  assert.ok(by(demoOvSecondDeputy).findings.includes('unused_privilege'));
  assert.equal((await g.post('/v1/oversight/access-reviews', g.who.deputy, { requestKey: w.next('rv') })).json().error, 'review_already_open');
  const self = await g.post('/v1/oversight/access-reviews/decide', g.who.auditor, { review: review.id, item: by(demoOvAuditor).ref, outcome: 'retain', note: 'Synthetic retain' });
  assert.equal(self.status, 403); assert.equal(self.json().error, 'self_review_refused');
  const short = await g.post('/v1/oversight/access-reviews/decide', g.who.auditor, { review: review.id, item: by(demoOvDeputy).ref, outcome: 'retain', note: 'Fine' + '.' });
  assert.equal(short.json().error, 'finding_explanation_required');
  assert.equal((await g.post('/v1/oversight/access-reviews/decide', g.who.deputy2, { review: review.id, item: by(demoOvAssistant).ref, outcome: 'retain', note: 'Synthetic retain' })).status, 403, 'another district cannot decide');
  for (const i of review.items) {
    const reviewer = i.personId === demoOvAuditor ? g.who.deputy : g.who.auditor;
    const outcome = i.personId === demoOvSecondDeputy ? 'removal_recommended' : 'retain';
    await w.ok(g.post('/v1/oversight/access-reviews/decide', reviewer, { review: review.id, item: i.ref, outcome, note: 'Synthetic decision: approvals were for separate audit samples.' }), 200);
  }
  const v = await g.get('/v1/oversight/packs', g.who.deputy);
  assert.equal(v.reviews[0].status, 'completed'); assert.equal(v.reviewDue, false);
  assert.deepEqual(v.removalRecommended.map((r: { personId: string }) => r.personId), [demoOvSecondDeputy]);
  const html = (await h.request('/ministry/oversight/packs', g.who.deputy)).text;
  assert.match(html, /data-review-due="no"/); assert.match(html, /data-access-decision="[^"]+:removal_recommended"/);
  assert.ok((await h.events()).filter(e => e.action === 'oversight.access.decide' && e.outcome === 'allowed').every(e => !JSON.stringify(e).includes('separate audit samples')));
});

test('M18-02: production refuses packs, disclosures and reviews until OP-1 to OP-3 are departmentally approved', async () => {
  const g = await world(), { w, h } = g;
  await g.wait(25);
  const prod = makeHospitalityServices(h.hospitalityStore, h.access, { clock: h.clock, registry: h.registryStore, production: true });
  const token = (cookie: string) => cookie.split('=')[1];
  const refusal = (e: Error) => e.message === 'oversight_pack_rules_pending';
  await assert.rejects(prod.oversightPacks.preparePack(token(g.who.assistant), { month: '2027-01', requestKey: w.next('pk') }), refusal);
  await assert.rejects(prod.oversightPacks.startReview(token(g.who.auditor), { requestKey: w.next('rv') }), refusal);
  const v = await g.get('/v1/oversight/packs', g.who.deputy);
  assert.equal(v.rules.productionReady, false);
  assert.ok(Object.values(v.rules.sources).every((s: any) => s.state === 'demo-default'));
});
