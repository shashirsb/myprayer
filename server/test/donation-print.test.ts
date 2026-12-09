// M05-03 (pre-GCP batch 6): donation receipts printed through the local test printer (the thermal stand-in on this branch): ESC/POS bytes
// with no QR, masked donor, the approved donation template, copy 1 then duplicates with a reason, retry after a failure before paper, no
// automatic retry after an unknown outcome, counter and printer binding, voided receipts refused, temple isolation and evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ticketBytes } from '../src/escpos.ts';
import { decodeEscpos } from '../src/escpos-preview.ts';
import { verifyChain } from '../src/evidence.ts';
import { fundWorld } from './fund-world.ts';

let n = 0;
const rk = () => 'dprkey-' + (++n) + '-' + Date.now();

test('donation receipt printing: original, failures, duplicates, template, isolation', async () => {
  const w = await fundWorld();
  const { h } = w;
  const issued = await w.donate('a', { amount: '1001', donor: { name: 'Lakshmi Devi Rao', phone: '9876501234' } });
  assert.equal(issued.status, 201, issued.text);
  const receipt = issued.json().receipt;
  const print = (body: object, who = w.counter.a) => h.request('/v1/donations/print', who, { receipt: receipt.id, printer: 'syn-printer-01', requestKey: rk(), ...body });
  assert.equal((await h.stepUp(w.counter.a, 'print:syn-counter-01')).status, 200);
  // Refusals: another temple's counter worker, a printer of another counter, the temple's accountant (no issue power).
  assert.equal((await print({}, w.counter.b)).status, 403);
  assert.equal((await print({ printer: 'syn-printer-02' })).json().error, 'printer_not_assigned');
  assert.equal((await print({}, w.accountant.a)).status, 403);
  // A jam before paper: failed, then the same request key retries the same copy and prints.
  h.testPrinter.script('syn-printer-01', 'jam_before_paper');
  const key = rk();
  const jam = (await print({ requestKey: key })).json().print;
  assert.deepEqual([jam.copy, jam.status], [1, 'failed_no_paper']);
  const ok = (await print({ requestKey: key })).json().print;
  assert.deepEqual([ok.copy, ok.status, ok.attempts.length], [1, 'printed', 2]);
  const out = h.testPrinter.latest(ok.id)!;
  const face = out.tickets![0];
  assert.deepEqual([face.noQr, face.label, face.number, face.amountMinor], [true, 'DONATION RECEIPT', receipt.number, 100100]);
  assert.doesNotMatch(JSON.stringify(out), /Lakshmi|9876501234/);
  const decoded = decodeEscpos(ticketBytes(out.tickets!));
  assert.deepEqual([decoded.qrPayloads.length, decoded.cuts, decoded.unknown.length], [0, 1, 0]);
  // A second copy needs a reason and prints DUPLICATE; an unknown outcome is not retried with the same key.
  assert.equal((await print({})).json().error, 'duplicate_reason_required');
  h.testPrinter.script('syn-printer-01', 'no_response');
  const lost = (await print({ reason: 'Devotee asked for a copy' })).json().print;
  assert.deepEqual([lost.copy, lost.status], [2, 'uncertain']);
  assert.equal((await print({ requestKey: lost.requestKey, reason: 'Devotee asked for a copy' })).json().replayed, true);
  const dup = (await print({ reason: 'Previous copy did not come out' })).json().print;
  assert.deepEqual([dup.copy, dup.status], [3, 'printed']);
  assert.equal(h.testPrinter.latest(dup.id)!.tickets![0].copy, 3);
  // An approved donation template applies to later prints and is named on the print.
  const t = (await h.request('/v1/receipts/templates/draft', w.officer, { kind: 'donation', language: 'en', header: 'Sri Kshetra Donation', footer: '80G details on request', reason: 'Temple wording', requestKey: rk() })).json().template;
  await h.request(`/temple/devotee/templates/${t.id}`, w.admin.a);
  assert.equal((await h.request('/v1/receipts/templates/decide', w.admin.a, { template: t.id, decision: 'approve', reason: 'As ordered' })).status, 200);
  const withTpl = (await print({ reason: 'Copy with the new wording' })).json().print;
  assert.equal(withTpl.layoutVersion, t.label);
  assert.deepEqual(h.testPrinter.latest(withTpl.id)!.tickets![0].headerLines, ['Sri Kshetra Donation']);
  // Staff page with the preview; temple B cannot open it.
  const page = (await h.request(`/temple/devotee/donation-prints/${receipt.id}`, w.counter.a)).text;
  assert.match(page, /data-print-status="1:printed"/);
  assert.match(page, /data-escpos-preview data-cuts="1" data-unknown="0"/);
  assert.equal((await h.request(`/temple/devotee/donation-prints/${receipt.id}`, w.counter.b)).status, 403);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'funds.donation.print.dispatch' && e.reason === 'printer_failed_before_paper'));
  assert.ok(events.some(e => e.action === 'funds.donation.print.dispatch' && e.reason === 'printer_outcome_unknown'));
  assert.ok(events.some(e => e.action === 'funds.donation.print.dispatch' && e.detail?.layoutVersion === t.label));
  assert.ok(!JSON.stringify(events).includes('Lakshmi'));
  assert.equal(verifyChain(events).ok, true);
});
