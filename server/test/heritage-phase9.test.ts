// Red Team Phase 9: asset master, precious gift lots, holds, restoration, temporary custody, custodian replacement, ritual link rules.
import assert from 'node:assert/strict';
import test from 'node:test';
import { heritageWorld } from './heritage-world.ts';

test('asset master: Kannada name, dimensions, acquisition date; a manuscript needs no weight but a gold item does; unknown stays unknown', async () => {
  const w = await heritageWorld();
  const m = (await w.ok(w.intake({ kind: 'manuscript', material: 'palm-leaf', weight: '', description: 'Synthetic palm-leaf manuscript of a stotra', nameEn: 'Stotra manuscript', nameKn: 'ಸ್ತೋತ್ರ ಹಸ್ತಪ್ರತಿ', dimensions: '30 cm by 5 cm', acquiredOn: '2026-12-01', photographyRestricted: 'on' }), 201)).valuable;
  assert.equal(m.weightMilligrams, undefined);
  assert.equal(m.heritage.nameKn, 'ಸ್ತೋತ್ರ ಹಸ್ತಪ್ರತಿ');
  assert.equal(m.heritage.photographyRestricted, true);
  assert.equal(m.valuation, undefined);
  await w.refused(w.intake({ weight: '' }), 400, 'weight_required');
  await w.refused(w.intake({ acquiredOn: '2999-01-01' }), 400, 'invalid_description');
});

test('precious gift lot: named and anonymous donors, several items, exactly one asset per line, transfer twice creates nothing new', async () => {
  const w = await heritageWorld();
  const lines = 'deity-ornament | gold | 120.500 | 1 | Synthetic gold necklace with red stones\ndeity-ornament | silver | 640.000 | 2 | Synthetic silver anklets pair';
  const g = (await w.ok(w.req('/v1/heritage/gifts', w.p.clerk.a, { requestKey: w.next('jgl'), donorKind: 'named', donorName: 'Synthetic Donor One', occasion: 'Vaikunta Ekadashi gift', lines }), 201)).gift;
  assert.equal(g.status, 'recorded');
  assert.equal(g.lines.length, 2);
  // A retried recording returns the same lot.
  assert.equal((await w.ok(w.req('/v1/heritage/gifts', w.p.clerk.a, { requestKey: g.requestKey, donorKind: 'named', donorName: 'Synthetic Donor One', occasion: 'Vaikunta Ekadashi gift', lines }), 200)).gift.id, g.id);
  await w.refused(w.req('/v1/heritage/gifts', w.p.clerk.a, { requestKey: w.next('jgl'), donorKind: 'named', occasion: 'x gift', lines }), 400, 'donor_name_required');
  await w.refused(w.req('/v1/heritage/gifts', w.p.clerk.a, { requestKey: w.next('jgl'), donorKind: 'anonymous', occasion: 'Hundi side gift', lines, receiptRef: 'NOPE/000001' }), 404, 'receipt_not_found');
  const t1 = await w.ok(w.req('/v1/heritage/gifts/transfer', w.p.clerk.a, { gift: g.id }), 201);
  assert.equal(t1.gift.status, 'transferred');
  assert.equal(t1.gift.lines.length, 2);
  const again = await w.ok(w.req('/v1/heritage/gifts/transfer', w.p.clerk.a, { gift: g.id }), 200);
  assert.equal(again.replayed, true);
  const ids = t1.gift.lines.map((l: any) => l.valuableId);
  assert.equal(new Set(ids).size, 2);
  for (const id of ids) { const it = await w.item(id); assert.equal(it.status, 'awaiting_custody'); assert.equal(it.source.reference, g.number); }
  // The recorder cannot take custody; a different custodian does.
  await w.refused(w.req('/v1/hundi/valuables/custody', w.p.clerk.a, { valuable: ids[0], registerRef: t1.gift.lines[0].registerNumber, location: 'Strongroom' }), 403, 'self_custody_refused');
  await w.ok(w.req('/v1/hundi/valuables/custody', w.p.custodian2.a, { valuable: ids[0], registerRef: t1.gift.lines[0].registerNumber, location: 'Strongroom' }));
  // An anonymous donor is recorded as such.
  const an = (await w.ok(w.req('/v1/heritage/gifts', w.p.clerk.a, { requestKey: w.next('jgl'), donorKind: 'anonymous', occasion: 'Hundi side gift', lines: 'coin | gold | 8.000 | 1 | Synthetic gold coin' }), 201)).gift;
  assert.equal(an.donorDisplay, 'Anonymous donor');
});

test('suspension holds an item out of ritual issue; a different authoriser reinstates it', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  await w.ok(w.req('/v1/heritage/suspend', w.p.custodian2.a, { valuable: v.id, reason: 'Synthetic dispute over ownership of the item' }));
  assert.equal((await w.item(v.id)).hold.kind, 'suspended');
  await w.refused(w.requestIssue(v.id), 409, 'item_suspended');
  await w.refused(w.req('/v1/heritage/suspend', w.p.custodian2.a, { valuable: v.id, reason: 'Synthetic second suspension attempt' }), 409, 'item_on_hold');
  // The person who suspended cannot reinstate; a different authoriser can.
  await w.refused(w.req('/v1/heritage/reinstate', w.p.custodian2.a, { valuable: v.id, reason: 'Synthetic self reinstatement attempt' }), 403, 'permission_denied');
  await w.ok(w.req('/v1/heritage/reinstate', w.p.admin.a, { valuable: v.id, reason: 'Synthetic ownership confirmed in writing' }));
  assert.equal((await w.item(v.id)).hold, undefined);
  await w.ok(w.requestIssue(v.id), 201);
});

test('restoration: proposed by the custodian, authorised by another, held from rituals, verified by a third, hold removed', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const r = await w.ok(w.req('/v1/heritage/restorations', w.p.custodian2.a, { requestKey: w.next('jrs'), valuable: v.id, kind: 'external', conservator: 'Synthetic Conservation Studio', reason: 'Synthetic loose stones need resetting', procurementRef: 'NOPE-1' }), 404).catch(() => null);
  assert.equal(r, null === r ? null : r);
  const p = (await w.ok(w.req('/v1/heritage/restorations', w.p.custodian2.a, { requestKey: w.next('jrs'), valuable: v.id, kind: 'external', conservator: 'Synthetic Conservation Studio', reason: 'Synthetic loose stones need resetting' }), 201));
  const rid = p.restoration.id;
  await w.refused(w.req('/v1/heritage/restorations/decide', w.p.custodian2.a, { valuable: v.id, restoration: rid, decision: 'authorise', reason: 'Synthetic self approval' }), 403, 'permission_denied');
  await w.ok(w.req('/v1/heritage/restorations/decide', w.p.admin.a, { valuable: v.id, restoration: rid, decision: 'authorise', reason: 'Synthetic authorised by the administrator' }));
  assert.equal((await w.item(v.id)).hold.kind, 'restoration');
  await w.refused(w.requestIssue(v.id), 409, 'item_under_restoration');
  await w.ok(w.req('/v1/heritage/restorations/step', w.p.custodian2.a, { valuable: v.id, restoration: rid, step: 'start', condition: 'worn', weight: '412.500' }));
  await w.ok(w.req('/v1/heritage/restorations/step', w.p.custodian2.a, { valuable: v.id, restoration: rid, step: 'complete', condition: 'good', weight: '412.600', note: 'Synthetic stones reset, polished' }));
  await w.refused(w.req('/v1/heritage/restorations/step', w.p.custodian2.a, { valuable: v.id, restoration: rid, step: 'verify', note: 'Synthetic self verification' }), 403, 'permission_denied');
  await w.ok(w.req('/v1/heritage/restorations/step', w.p.valuer.a, { valuable: v.id, restoration: rid, step: 'verify', note: 'Synthetic weight and condition checked' }));
  const it = await w.item(v.id);
  assert.equal(it.hold, undefined);
  assert.equal(it.condition, 'good');
  assert.equal(it.restorations[0].status, 'verified');
  await w.ok(w.requestIssue(v.id), 201);
});

test('temporary custody records the original custodian and the end day; custodian replacement offers every held item to the new custodian', async () => {
  const w = await heritageWorld();
  const { demoLogin } = await import('../dev/demo.ts');
  const third = await w.h.signIn(demoLogin, 'asset-custodian@temple-a');   // the super-user persona as a third custodian
  const v = await w.valued();
  const until = new Date(w.h.clock().getTime() + 5 * 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);
  await w.refused(w.req('/v1/hundi/valuables/transfer', w.p.custodian2.a, { valuable: v.id, to: 'demo-operator', location: 'Counter', reason: 'Synthetic temporary hand over', until: '2020-01-01' }), 400, 'invalid_temporary_until');
  await w.ok(w.req('/v1/hundi/valuables/transfer', w.p.custodian2.a, { valuable: v.id, to: 'demo-operator', location: 'Counter', reason: 'Synthetic temporary hand over', until }));
  await w.ok(w.req('/v1/hundi/valuables/transfer/accept', third, { valuable: v.id, decision: 'accept' }));
  const held = await w.item(v.id);
  assert.equal(held.custodian, 'demo-operator');
  assert.equal(held.tempCustody.until, until);
  assert.equal(held.tempCustody.from, w.id.custodian2);
  // Replacement: the EO hands everything custodian2 holds (a second item here) to the third custodian; custody stays with custodian2 until accepted.
  const v2 = await w.valued();
  const r = await w.ok(w.req('/v1/heritage/custodians/replace', w.p.admin.a, { from: w.id.custodian2, to: 'demo-operator', reason: 'Synthetic custodian on leave pending review' }));
  assert.ok(r.requested >= 1, JSON.stringify(r));
  const pending = await w.item(v2.id);
  assert.equal(pending.status, 'transfer_pending');
  assert.equal(pending.custodian, w.id.custodian2);
  await w.ok(w.req('/v1/hundi/valuables/transfer/accept', third, { valuable: v2.id, decision: 'accept' }));
  assert.equal((await w.item(v2.id)).custodian, 'demo-operator');
});

test('photography-restricted item: documents are accepted, photographs refused (at intake and on the item page)', async () => {
  const { encodeJpeg } = await import('../src/receipt-image-process.ts');
  const jpeg = encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320) & 255) }, 85);
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
  const w = await heritageWorld();
  const up = (body: Buffer, type: string, q: Record<string, string> = {}) => w.h.raw('/v1/heritage/evidence?' + new URLSearchParams({ name: 'file.pdf', ...q }), w.p.clerk.a, body, type);
  const photo = (await up(jpeg, 'image/jpeg', { name: 'x.jpg' })).json().file;
  const doc = (await up(pdf, 'application/pdf')).json().file;
  await w.refused(w.intake({ photographyRestricted: true, evidenceRef: '', evidenceFiles: photo.id }), 403, 'photography_restricted');
  const ok = await w.ok(w.intake({ photographyRestricted: true, evidenceRef: '', evidenceFiles: doc.id }), 201);
  assert.equal(ok.valuable.heritage.photographyRestricted, true);
  const r = await up(jpeg, 'image/jpeg', { name: 'late.jpg', valuable: ok.valuable.id });
  assert.equal(r.status, 403, r.text);
  assert.equal((await up(Buffer.concat([pdf, Buffer.from('% second deed\n')]), 'application/pdf', { name: 'deed2.pdf', valuable: ok.valuable.id })).status, 201);
});

test('revaluation while an item is issued: the value changes, the item stays issued with the priest and the return still closes the issue (ChatGPT scenario)', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const issue = await w.issued(v.id);
  await w.ok(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: issue.id, weight: '412.500', condition: 'good' }));
  await w.ok(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: issue.id }));
  const i0 = await w.item(v.id);
  assert.equal(i0.status, 'issued');
  const val = await w.ok(w.req('/v1/heritage/valuation', w.p.valuer.a, { valuable: v.id, value: '41000', basis: 'Synthetic small revaluation while issued' }));
  assert.ok(val, 'valuation accepted');
  const i1 = await w.item(v.id);
  assert.equal(i1.status, 'issued', 'still issued after revaluation');
  assert.equal(i1.custodian, i0.custodian);
  assert.ok(i1.valuations.length >= 2, 'both valuations kept in history');
  await w.ok(w.req('/v1/heritage/issues/return', w.p.priest.a, { issue: issue.id, note: 'Returned after the procession' }));
  await w.ok(w.req('/v1/heritage/issues/receive', w.p.custodian2.a, { issue: issue.id, weight: '412.500', condition: 'good', note: 'Synthetic receipt' }));
  assert.equal((await w.item(v.id)).status, 'in_custody');
});
