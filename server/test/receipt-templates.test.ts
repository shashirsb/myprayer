// M04-01 (pre-GCP batch 6): receipt templates: draft, digital preview (ESC/POS bytes decoded), independent approval after preview,
// supersession, the current version printed on tickets and named in the print evidence, temple isolation and RBAC.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ticketBytes } from '../src/escpos.ts';
import { decodeEscpos, escposPreviewSvg } from '../src/escpos-preview.ts';
import { verifyChain } from '../src/evidence.ts';
import { bookingWorld } from './booking-world.ts';

let n = 0;
const rk = () => 'tplkey-' + (++n) + '-' + Date.now();

test('ESC/POS preview decodes the pilot command subset: bands, QR payload, cuts; no unknown bytes', () => {
  const face = { templeName: 'SYN TEMPLE', registryCode: 'TR-SYN-STATE-000001', offeringName: 'DARSHAN', kind: 'darshan', date: '2026-12-31', start: '06:00', end: '07:00',
    number: 'N1', index: 1, of: 2, copy: 1, qr: 'QR-PAYLOAD-1', amountMinor: 3000, issuedAt: '2026-12-31T00:00:00Z', headerLines: ['OM NAMAH SHIVAYA'], footerLines: ['NO REFUNDS AFTER ENTRY'] };
  const bytes = ticketBytes([face, { ...face, index: 2, qr: 'QR-PAYLOAD-2' }]);
  const d = decodeEscpos(bytes);
  assert.deepEqual([d.cuts, d.qrPayloads, d.unknown.length], [2, ['QR-PAYLOAD-1', 'QR-PAYLOAD-2'], 0]);
  const longer = decodeEscpos(ticketBytes([face])).height, shorter = decodeEscpos(ticketBytes([{ ...face, headerLines: [], footerLines: [] }])).height;
  assert.ok(longer > shorter);
  assert.match(escposPreviewSvg(bytes, 'Preview'), /^<svg [^>]*data-escpos-preview data-cuts="2" data-unknown="0"/);
});

test('templates: drafted, previewed, approved by a different person, printed on later tickets with the version named; isolation and RBAC', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const draft = (session: string, body: object = {}) => h.request('/v1/receipts/templates/draft', session, { kind: 'ticket', language: 'en', header: 'Om Namah Shivaya\nDarshan ticket', footer: 'No refund after entry', reason: 'Temple wording for tickets', requestKey: rk(), ...body });
  assert.equal((await draft(w.officer.a, { header: 'line\n'.repeat(8), footer: '' })).json().error, 'too_many_lines');
  assert.equal((await draft(w.officer.a, { header: 'ಓಂ' })).json().error, 'invalid_line');
  assert.equal((await draft(w.officer.a, { language: 'hi' })).json().error, 'language_not_offered');
  assert.equal((await draft(w.cashier.a)).status, 403);
  const d = await draft(w.officer.a);
  assert.equal(d.status, 201, d.text);
  const t = d.json().template;
  assert.match(t.label, /\/TPL\/ticket\/v1$/);
  assert.equal((await draft(w.officer.a)).json().error, 'template_already_open');
  // The drafter cannot approve (no approval power); temple B's administrator cannot see or decide it; approval needs a preview first.
  assert.equal((await h.request('/v1/receipts/templates/decide', w.officer.a, { template: t.id, decision: 'approve', reason: 'Looks right' })).status, 403);
  assert.equal((await h.request('/v1/receipts/templates/decide', w.admin.b, { template: t.id, decision: 'approve', reason: 'Looks right' })).status, 403);
  assert.equal((await h.request('/v1/receipts/templates/decide', w.admin.a, { template: t.id, decision: 'approve', reason: 'Looks right' })).json().error, 'preview_required');
  assert.equal((await h.request(`/temple/devotee/templates/${t.id}`, w.officer.b)).status, 403);
  const page = (await h.request(`/temple/devotee/templates/${t.id}`, w.admin.a)).text;
  assert.match(page, /data-preview="template" data-bytes="\d+"/);
  assert.match(page, /data-escpos-preview data-cuts="1" data-unknown="0"/);
  assert.match(page, /data-form="template-decide"/);
  const ok = await h.request('/v1/receipts/templates/decide', w.admin.a, { template: t.id, decision: 'approve', reason: 'Matches the temple order' });
  assert.equal(ok.status, 200, ok.text);
  assert.match((await h.request('/temple/devotee/templates', w.officer.a)).text, /:approved"/);
  // A ticket printed now carries the lines and names the version; temple B's print does not.
  const print = async (t0: 'a' | 'b') => {
    const hold = await w.hold(t0, 1);
    const order = await w.order(t0, hold.id);
    await w.capture(t0, order);
    const receipt = w.receipts(t0).at(-1)!;
    assert.equal((await h.stepUp(w.cashier[t0], 'print:syn-counter-01')).status, 200);
    const r = await h.request('/v1/ticketing/prints', w.cashier[t0], { receipt: receipt.id, count: 1, requestKey: rk() + '-print', printer: 'syn-printer-01' });
    assert.equal(r.status, 201, r.text);
    return h.testPrinter.latest(r.json().job.id)!;
  };
  const out = await print('a');
  assert.deepEqual([out.tickets![0].headerLines, out.tickets![0].footerLines, out.tickets![0].template], [['Om Namah Shivaya', 'Darshan ticket'], ['No refund after entry'], t.label]);
  assert.equal(decodeEscpos(ticketBytes(out.tickets!)).unknown.length, 0);
  assert.equal((await print('b')).tickets![0].template, undefined);
  // A second version supersedes the first.
  const v2 = (await draft(w.officer.a, { header: 'Sri Kshetra', footer: '' })).json().template;
  await h.request(`/temple/devotee/templates/${v2.id}`, w.admin.a);
  assert.equal((await h.request('/v1/receipts/templates/decide', w.admin.a, { template: v2.id, decision: 'approve', reason: 'New wording ordered' })).status, 200);
  const all = [...h.hospitalityStore.data.receiptTemplates.values()].filter(x => x.institution === 'syn-temple-a');
  assert.deepEqual(all.map(x => [x.version, x.status, !!x.current]).sort(), [[1, 'superseded', false], [2, 'approved', true]]);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'ticketing.ticket.print.dispatch' && e.detail?.layoutVersion === t.label));
  for (const a of ['receipt.template.draft', 'receipt.template.preview', 'receipt.template.decide']) assert.ok(events.some(e => e.action === a && e.outcome === 'allowed'), a);
  assert.ok(events.some(e => e.action === 'receipt.template.decide' && e.reason === 'preview_required'));
  assert.equal(verifyChain(events).ok, true);
});
