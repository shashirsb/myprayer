// M15-01..03 (pre-GCP batch 7): appraisal attachments and the valuation threshold, staged inventory import with independent review,
// write-off and claim postings, simulated external notices with retries, and sealed archives with verification and restore. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { heritageWorld } from './heritage-world.ts';

const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);
type W = Awaited<ReturnType<typeof heritageWorld>>;
const appraise = (w: W, valuable: string, who: string, fields: Record<string, string> = {}, seed = 1) => {
  const q = new URLSearchParams({ valuable, requestKey: w.next('apr-key'), appraiser: 'Synthetic Registered Valuers', reference: 'APR-SYN-' + w.next('r').slice(-4), appraisedOn: w.day(-1), value: '600000', ...fields });
  return w.h.raw('/v1/heritage/appraisals?' + q, who, jpeg(seed));
};
const lastEvent = async (w: W, action: string) => [...await w.h.events()].reverse().find(e => e.action === action);

test('M15-01: a valuation above the appraisal threshold needs a current appraisal document; reads are private and audited', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  // ₹6,00,000 is above the JH-11 proposed threshold (₹5,00,000): refused without an appraisal.
  await w.refused(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '600000', basis: 'Synthetic market revaluation' }), 409, 'appraisal_required');
  // The other temple's valuer, a custodian, and a stale appraisal date are refused.
  const other = await appraise(w, v.id, w.p.valuer.b);
  assert.equal(other.status, 403, other.text);
  assert.equal((await appraise(w, v.id, w.p.custodian2.a)).status, 403);
  const stale = await appraise(w, v.id, w.p.valuer.a, { appraisedOn: w.day(-40) });
  assert.equal(stale.status, 201, stale.text);
  await w.refused(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '600000', basis: 'Synthetic market revaluation' }), 409, 'appraisal_required');
  assert.equal((await appraise(w, v.id, w.p.valuer.a, { appraisedOn: w.day(2) })).status, 400, 'a future date is refused');
  // A current appraisal; replaying the same upload returns it.
  const key = w.next('apr-key');
  const up = await appraise(w, v.id, w.p.valuer.a, { requestKey: key }, 2);
  assert.equal(up.status, 201, up.text);
  const ap = up.json().appraisal;
  assert.equal(ap.key, undefined, 'the storage key is never returned');
  assert.match(ap.number, /\/JAP-\d{4}\/000002$/);
  assert.equal((await appraise(w, v.id, w.p.valuer.a, { requestKey: key }, 2)).json().replayed, true);
  const valued = await w.ok(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '600000', basis: 'Synthetic market revaluation' }));
  assert.equal(valued.valuable.pendingRevaluation, true);
  assert.equal((await lastEvent(w, 'heritage.valuation.record'))?.detail?.appraisalNumber, ap.number);
  // Image reads: temple readers of that temple only, each read evidenced; never the other temple or the Ministry.
  const img = await w.h.raw(`/temple/heritage-records/appraisals/${ap.id}/image`, w.p.clerk.a);
  assert.equal(img.status, 200, img.text);
  assert.equal(img.headers['content-type'], 'image/jpeg');
  assert.ok((await lastEvent(w, 'heritage.appraisal.read'))?.outcome === 'allowed');
  assert.equal((await w.h.raw(`/temple/heritage-records/appraisals/${ap.id}/image`, w.p.clerk.b)).status, 403);
  assert.equal((await w.h.raw(`/temple/heritage-records/appraisals/${ap.id}/image`, w.p.ministry1)).status, 403);
  // Screen: the item drawer lists the appraisal and offers the capture control to the valuer.
  const page = await w.h.request(`/temple/heritage-records/items/${v.id}`, w.p.valuer.a);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-appraisals="2"/);
  assert.match(page.text, /data-upload-form="appraisal-details-/);
});

test('M15-01: staged import is validated, reviewed by someone else, applied once through the ordinary intake', async () => {
  const w = await heritageWorld();
  const csv = ['kind,material,description,quantity,weight,reference,evidenceRef,condition',
    'deity-ornament,gold,Synthetic gold necklace from the legacy register,1,85.250,LEG-REG-0001,EVD-L-0001,good',
    'ritual-vessel,silver,"Synthetic silver plate, engraved",1,410.000,LEG-REG-0002,EVD-L-0002,fair',
    'artefact,unobtainium,Synthetic row with an unknown material,1,10.000,LEG-REG-0003,EVD-L-0003,good',
    'deity-ornament,gold,Synthetic gold necklace from the legacy register,1,85.250,LEG-REG-0001,EVD-L-0004,good'].join('\n');
  const stage = (who: string, key = w.next('imp-key'), body = csv, type = 'text/csv') => w.h.raw(`/v1/heritage/imports?requestKey=${key}&reference=LEGACY-VOL-7`, who, Buffer.from(body), type);
  assert.equal((await stage(w.p.valuer.a)).status, 403, 'only custodians stage');
  assert.equal((await stage(w.p.clerk.a, w.next('imp-key'), csv, 'image/jpeg')).status, 415);
  assert.equal((await stage(w.p.clerk.a, w.next('imp-key'), 'colour,size\nred,big')).status, 400);
  const staged = await stage(w.p.clerk.a);
  assert.equal(staged.status, 201, staged.text);
  const batch = staged.json().batch;
  assert.equal(batch.validRows, 2);
  assert.equal(batch.invalidRows, 2);
  assert.deepEqual(batch.rows[2].errors, ['material']);
  assert.match(batch.rows[3].errors.join(','), /duplicate_of_line_2/);
  // The stager cannot review; the other temple cannot; a different custodian approves.
  await w.refused(w.req('/v1/heritage/imports/review', w.p.clerk.a, { batch: batch.id, decision: 'approve', reason: 'Synthetic self review' }), 403, 'self_review_refused');
  assert.equal((await w.req('/v1/heritage/imports/review', w.p.custodian2.b, { batch: batch.id, decision: 'approve', reason: 'Synthetic other temple' })).status, 403);
  await w.refused(w.req('/v1/heritage/imports/apply', w.p.clerk.a, { batch: batch.id }), 409, 'invalid_import_state');
  await w.ok(w.req('/v1/heritage/imports/review', w.p.custodian2.a, { batch: batch.id, decision: 'approve', reason: 'Checked against the legacy register volume' }));
  await w.refused(w.req('/v1/heritage/imports/apply', w.p.custodian2.a, { batch: batch.id }), 403, 'not_import_stager');
  const applied = await w.ok(w.req('/v1/heritage/imports/apply', w.p.clerk.a, { batch: batch.id }));
  assert.deepEqual([applied.batch.applied.intaken, applied.batch.applied.replayed, applied.batch.applied.refused], [2, 0, 0]);
  const again = await w.ok(w.req('/v1/heritage/imports/apply', w.p.clerk.a, { batch: batch.id }));
  assert.deepEqual([again.batch.applied.intaken, again.batch.applied.replayed], [0, 2], 'a second apply takes nothing in twice');
  const item = await w.item(applied.batch.rows[1].valuableId);
  assert.equal(item.source.kind, 'inventory');
  assert.equal(item.status, 'awaiting_custody', 'imported items still need first custody by someone else');
  // Screen.
  const page = await w.h.request('/temple/heritage-records/imports/' + batch.id, w.p.clerk.a);
  assert.match(page.text, /data-row-outcome="2:replayed"/);
  assert.match(page.text, /data-row-errors="4:material"/);
});

test('M15-02: write-off and settled claim post once to the heritage journal; notices go to police, insurer and Ministry with retries', async () => {
  const w = await heritageWorld();
  const sim = w.h.hospitality.heritageNoticeSim!;
  const a = await w.valued();
  const proposed = (await w.ok(w.req('/v1/heritage/coverages', w.p.accountant.a, { requestKey: w.next('jcv'), insurer: 'SYN-INSURER-1', items: a.id, sumInsured: '45000', premium: '900', startDay: w.day(-10), endDay: w.day(300) }), 201)).coverage;
  await w.ok(w.req('/v1/heritage/coverages/decide', w.p.finance.a, { coverage: proposed.id, decision: 'approve', reason: 'Synthetic independent approval' }));
  await w.ok(w.req('/v1/heritage/coverages/bind', w.p.accountant.a, { coverage: proposed.id }));
  sim.script('fail', 'fail', 'fail');
  const inc = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: a.id, kind: 'theft', policeReference: 'FIR-SYN-009/2027', discoveredAt: w.local(-2),
    description: 'Synthetic theft from the strongroom discovered at morning count' }), 201)).incident;
  await w.ok(w.req('/v1/heritage/incidents/claim', w.p.accountant.a, { incident: inc.id, coverage: proposed.id }));
  await w.ok(w.req('/v1/heritage/incidents/claim/decide', w.p.accountant.a, { incident: inc.id, outcome: 'settled', amount: '30000' }));
  await w.ok(w.req('/v1/heritage/incidents/close', w.p.finance.a, { incident: inc.id, outcome: 'written_off', reason: 'Not recovered; claim settled by the insurer' }));
  const records = w.h.hospitality.heritageRecords!;
  // Running the settlement again (as the sweep does) posts nothing new.
  assert.deepEqual(await records.settleIncident(inc.id), { posted: 0, queued: 0 });
  const view = await w.ok(w.req('/v1/heritage/records', w.p.finance.a));
  const journal = view.journal as { kind: string; totalMinor: number; lines: { account: string; debitMinor: number; creditMinor: number }[] }[];
  assert.deepEqual(journal.map(j => [j.kind, j.totalMinor]).sort(), [['heritage_claim_settled', 3000000], ['heritage_write_off', 4000000]]);
  for (const j of journal) assert.equal(j.lines.reduce((n, l) => n + l.debitMinor - l.creditMinor, 0), 0, 'balanced');
  assert.deepEqual(journal.find(j => j.kind === 'heritage_write_off')!.lines.map(l => l.account), ['5910-DEMO', '1510-DEMO']);
  // Notices: police on report, Ministry and insurer on write-off. Three scripted failures, then deliveries; the third failure exhausts the police notice.
  const notices = () => w.ok(w.req('/v1/heritage/records', w.p.clerk.a)).then(v => v.notices as { id: string; recipient: string; trigger: string; status: string; attempts: number }[]);
  assert.deepEqual((await notices()).map(n => n.recipient + ':' + n.trigger).sort(), ['insurer:written_off', 'ministry:written_off', 'police:reported']);
  await records.deliverNotices(w.h.clock());
  let list = await notices();
  assert.ok(list.every(n => n.attempts === 1 && n.status === 'queued'), JSON.stringify(list));
  for (let i = 0; i < 3; i++) { w.h.advance(20 * 60_000); await records.deliverNotices(w.h.clock()); }
  list = await notices();
  assert.ok(list.every(n => n.status === 'sent'), JSON.stringify(list));
  assert.equal(sim.sent.length, 3);
  // A notice that ran out of attempts is visible and can be re-queued by a custodian.
  sim.script('fail', 'fail', 'fail');
  const b = await w.valued({}, '40000');
  const lost = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: b.id, kind: 'loss', discoveredAt: w.local(-1), description: 'Item cannot be found after a full search' }), 201)).incident;
  for (let i = 0; i < 3; i++) { await records.deliverNotices(w.h.clock()); w.h.advance(20 * 60_000); }
  w.h.resetSessions(); await w.signAll();
  const failed = (await notices()).find(n => n.recipient === 'police' && n.status === 'failed');
  assert.ok(failed, 'the police notice for ' + lost.number + ' failed after three attempts');
  assert.equal((await w.req('/v1/heritage/notices/retry', w.p.priest.a, { notice: failed.id })).status, 403);
  await w.ok(w.req('/v1/heritage/notices/retry', w.p.clerk.a, { notice: failed.id }));
  await records.deliverNotices(w.h.clock());
  assert.equal((await notices()).find(n => n.id === failed.id)?.status, 'sent');
  const page = await w.h.request('/temple/heritage-records', w.p.finance.a);
  assert.match(page.text, /data-journal="writeoff:[^"]+:4000000"/);
  assert.match(page.text, /data-notice="[^"]+:ministry:written_off:sent"/);
});

test('M15-03: sealed archive of closed heritage and maintenance records verifies, detects tampering and restores missing records', async () => {
  const w = await heritageWorld();
  const a = await w.valued();
  const inc = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: a.id, kind: 'loss', discoveredAt: w.local(-1), description: 'Item cannot be found after a full search' }), 201)).incident;
  await w.ok(w.req('/v1/heritage/incidents/close', w.p.finance.a, { incident: inc.id, outcome: 'written_off', reason: 'Not recovered after the search period' }));
  // Nothing is old enough yet.
  await w.refused(w.req('/v1/heritage/archives', w.p.finance.a, { requestKey: w.next('arc-key') }), 409, 'nothing_to_archive');
  await w.jump(91 * 86_400_000);
  assert.equal((await w.req('/v1/heritage/archives', w.p.clerk.a, { requestKey: w.next('arc-key') })).status, 403, 'custodians do not seal');
  const key = w.next('arc-key');
  const sealed = await w.ok(w.req('/v1/heritage/archives', w.p.finance.a, { requestKey: key }), 201);
  const arc = sealed.archive;
  assert.ok(arc.entries.some((e: { kind: string; id: string }) => e.kind === 'heritageIncidents' && e.id === inc.id));
  assert.equal((await w.ok(w.req('/v1/heritage/archives', w.p.finance.a, { requestKey: key }))).replayed, true);
  await w.refused(w.req('/v1/heritage/archives', w.p.finance.a, { requestKey: w.next('arc-key') }), 409, 'nothing_to_archive');
  const verified = await w.ok(w.req('/v1/heritage/archives/verify?id=' + arc.id, w.p.clerk.a));
  assert.equal(verified.intact, true);
  assert.equal((await w.req('/v1/heritage/archives/verify?id=' + arc.id, w.p.clerk.b)).status, 403);
  // Lose the live incident; restore brings it back exactly; a second restore finds it present.
  const funds = w.h.fundStore as unknown as { data: { heritageIncidents: Map<string, unknown> } };
  const before = structuredClone(funds.data.heritageIncidents.get(inc.id));
  funds.data.heritageIncidents.delete(inc.id);
  const restored = await w.ok(w.req('/v1/heritage/archives/restore', w.p.finance.a, { archive: arc.id }));
  assert.ok(restored.restored >= 1);
  assert.deepEqual(funds.data.heritageIncidents.get(inc.id), before);
  const second = await w.ok(w.req('/v1/heritage/archives/restore', w.p.finance.a, { archive: arc.id }));
  assert.equal(second.restored, 0);
  // Tampering with the stored bundle is detected and blocks restore.
  const hosp = w.h.hospitalityStore as unknown as { data: { heritageArchives: Map<string, { payload: { record: Record<string, unknown> }[] }> } };
  const stored = hosp.data.heritageArchives.get(arc.id)!;
  stored.payload[0].record.status = 'reported';
  const tampered = await w.ok(w.req('/v1/heritage/archives/verify?id=' + arc.id, w.p.finance.a));
  assert.equal(tampered.intact, false);
  await w.refused(w.req('/v1/heritage/archives/restore', w.p.finance.a, { archive: arc.id }), 409, 'archive_tampered');
  const page = await w.h.request('/temple/heritage-records/archives/' + arc.id, w.p.finance.a);
  assert.match(page.text, /data-archive-verify="tampered"/);
});

test('M15 rules JH-11..JH-13 are proposed values with an approver; production refuses until approved', async () => {
  const { heritageRules, heritageSettings } = await import('../src/heritage-policy.ts');
  for (const id of ['JH-11', 'JH-12', 'JH-13']) {
    const r = heritageRules.find(x => x.id === id)!;
    assert.ok(r && r.approver && r.rationale && Object.keys(r.parameters).length, id);
  }
  const s = heritageSettings([], true);
  assert.equal(s.productionReady, false);
  assert.ok(['JH-11', 'JH-12', 'JH-13'].every(id => s.missing.includes(id)));
});
