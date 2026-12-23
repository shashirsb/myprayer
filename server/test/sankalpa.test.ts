// Sankalpa details (Red Team Phase 3): per-offering setting (off by default), the same approval chain as other offering changes, validation at
// the counter and online, details kept with the booking when the setting changes later, shown on the ticket and the priest's list only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bookingWorld } from './booking-world.ts';


const config = { name: 'mandatory', gothra: 'mandatory', nakshatra: 'optional', rashi: 'optional', onBehalf: 'yes', family: 'yes' };
let n = 0;
const rk = () => 'sk-key-' + (++n) + '-' + Date.now();

async function configure(w: Awaited<ReturnType<typeof bookingWorld>>, item: string, body: Record<string, unknown>) {
  const { h } = w;
  const ask = await h.request('/v1/ticketing/items/sankalpa', w.officer.a, { item, reason: 'Priests need these for the sankalpa', ...body });
  assert.equal(ask.status, 200, ask.text);
  const eo = await h.request('/v1/ticketing/items/sankalpa/decide', w.admin.a, { item, decision: 'approve', reason: 'Checked with the priest' });
  assert.equal(eo.status, 200, eo.text);
  const dc = await h.request('/v1/ticketing/items/sankalpa/decide', w.reviewer, { item, decision: 'approve', reason: 'Approved for the district' });
  assert.equal(dc.status, 200, dc.text);
}

test('sankalpa is off by default and changes only through the administrator, EO and DC chain', async () => {
  const w = await bookingWorld(); const { h } = w; const item = w.item.a;
  const stored = async () => (await h.ticketingStore.item(item))!;
  assert.equal((await stored()).sankalpa, undefined, 'default: nothing asked');
  // A hold on an offering that does not ask ignores any details sent with it (nothing is collected unless configured).
  const plain = await h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 1, requestKey: rk(), sk_name: 'Should not be kept', sk_gothra: 'Kashyapa' });
  assert.equal(plain.status, 201, plain.text);
  assert.equal(h.slotStore.holdsById.get(plain.json().hold.id)?.sankalpa, undefined);
  // Cashier cannot ask; an invalid mode is refused; no reason is refused.
  assert.equal((await h.request('/v1/ticketing/items/sankalpa', w.cashier.a, { item, reason: 'x'.repeat(10), ...config })).status, 403);
  assert.equal((await h.request('/v1/ticketing/items/sankalpa', w.officer.a, { item, reason: 'Needed for the priest', name: 'sometimes' })).status, 400);
  assert.equal((await h.request('/v1/ticketing/items/sankalpa', w.officer.a, { item, reason: '', ...config })).status, 400);
  const ask = await h.request('/v1/ticketing/items/sankalpa', w.officer.a, { item, reason: 'Priests need these for the sankalpa', ...config });
  assert.equal(ask.status, 200, ask.text);
  assert.equal((await h.request('/v1/ticketing/items/sankalpa', w.officer.a, { item, reason: 'Again please', ...config })).status, 409, 'one request at a time');
  assert.equal((await stored()).sankalpa, undefined, 'pending changes nothing');
  assert.equal((await h.request('/v1/ticketing/items/sankalpa/decide', w.officer.a, { item, decision: 'approve', reason: 'My own request' })).status, 403, 'not the requester');
  assert.ok([403, 409].includes((await h.request('/v1/ticketing/items/sankalpa/decide', w.reviewer, { item, decision: 'approve', reason: 'Skip the EO step' })).status), 'the DC cannot go first');
  assert.equal((await h.request('/v1/ticketing/items/sankalpa/decide', w.admin.a, { item, decision: 'approve', reason: 'Checked with the priest' })).status, 200);
  assert.equal((await stored()).sankalpa, undefined, 'still waiting for the DC');
  assert.equal((await h.request('/v1/ticketing/items/sankalpa/decide', w.reviewer, { item, decision: 'reject', reason: 'Not now' })).status, 200);
  assert.equal((await stored()).sankalpa, undefined, 'a rejection changes nothing');
  await configure(w, item, config);
  const now = (await stored()).sankalpa!;
  assert.deepEqual([now.name, now.gothra, now.nakshatra, now.onBehalf, now.family], ['mandatory', 'mandatory', 'optional', true, true]);
});

test('counter sale: mandatory details are required, "not known" is allowed, details travel hold → receipt → ticket, and a later change does not touch them', async () => {
  const w = await bookingWorld(); const { h } = w; const item = w.item.a;
  await configure(w, item, config);
  const hold = (extra: Record<string, unknown>) => h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 2, requestKey: rk(), ...extra });
  assert.equal((await hold({})).status, 400, 'name and gothra are required');
  assert.equal((await hold({ sk_name: 'Lakshmi Hegde' })).status, 400, 'gothra is required');
  assert.equal((await hold({ sk_name: '<b>x</b>', sk_gothra: 'Kashyapa' })).status, 400, 'no markup in a name');
  const bad = await hold({ sk_name: 'Lakshmi Hegde', sk_gothra: 'Kashyapa', sk_family: Array.from({ length: 11 }, (_, i) => 'Member ' + i).join(',') });
  assert.equal(bad.status, 400);
  // A devotee who does not know the gothra says so; Kannada names are accepted.
  const ok = await hold({ sk_name: 'ಲಕ್ಷ್ಮಿ ಹೆಗಡೆ', sk_gothra_unknown: 'on', sk_nakshatra: 'Rohini', sk_behalf: 'on', sk_family: 'ರಾಮ ಹೆಗಡೆ, Sita Hegde' });
  assert.equal(ok.status, 201, ok.text);
  const entry = h.slotStore.holdsById.get(ok.json().hold.id)!.sankalpa!;
  assert.deepEqual([entry.name, entry.gothra, entry.unknown, entry.nakshatra, entry.onBehalf, entry.family], ['ಲಕ್ಷ್ಮಿ ಹೆಗಡೆ', undefined, ['gothra'], 'Rohini', true, ['ರಾಮ ಹೆಗಡೆ', 'Sita Hegde']]);
  assert.equal(entry.rashi, undefined, 'optional and left blank stays blank');
  const order = await w.order('a', ok.json().hold.id);
  assert.equal((await w.capture('a', order)).status, 200);
  const receipt = w.receipts('a').at(-1)!;
  assert.deepEqual(receipt.sankalpa, entry);
  // The setting is turned off later: the booking keeps its details and the snapshot of what was asked.
  const off = { name: 'off', gothra: 'off', nakshatra: 'off', rashi: 'off', onBehalf: 'no', family: 'no' };
  await configure(w, item, off);
  assert.equal((await h.ticketingStore.item(item))!.sankalpa!.name, 'off');
  assert.deepEqual(w.receipts('a').at(-1)!.sankalpa, entry, 'the original booking details are preserved');
  assert.equal(h.slotStore.holdsById.get(ok.json().hold.id)!.offering.sankalpa!.gothra, 'mandatory', 'and so is the setting it was made under');
  // New sales no longer ask.
  assert.equal((await hold({})).status, 201);
});

test('online booking asks the same details, recovers them, and the public gate-facing checks never carry them', async () => {
  const w = await bookingWorld(); const { h } = w; const item = w.item.a; const code = w.code('a');
  await configure(w, item, { ...config, name: 'optional' });
  const date = w.slotOf(w.slot.a).date;
  const page = (await h.request(`/temples/${code}/tickets?date=${date}`)).text;
  assert.match(page, /data-sankalpa-for="/, 'the page offers the fields for this offering');
  assert.match(page, /name="sk_gothra"[^>]*required/, 'a required field is marked');
  assert.match(page, /sk_gothra_unknown/, 'with an "I do not know" choice');
  const kn = (await h.request(`/temples/${code}/tickets?date=${date}&lang=kn`)).text;
  assert.match(kn, /ಗೋತ್ರ/);
  const pub = (verb: string) => `/v1/public/temples/${encodeURIComponent(code)}/tickets/${verb}`;
  const noGothra = await h.request(pub('book'), '', { slot: w.slot.a, paid: 1, phone: '9876500011', requestKey: rk(), sk_name: 'Meera' });
  assert.equal(noGothra.status, 400, noGothra.text);
  const booked = await h.request(pub('book'), '', { slot: w.slot.a, paid: 1, phone: '9876500011', requestKey: rk(), sk_name: 'Meera Rao', sk_gothra: 'Bharadvaja', sk_rashi: 'Simha', sk_family: 'Arjun Rao' });
  assert.equal(booked.status, 201, booked.text);
  assert.equal(booked.json().sankalpa.gothra, 'Bharadvaja');
  const paid = await h.request(pub('pay'), '', { booking: booked.json().booking, outcome: 'captured' });
  assert.equal(paid.status, 200, paid.text);
  // Recovery with number and phone returns the details to the devotee.
  const back = await h.request(pub('recover'), '', { number: booked.json().number, phone: '9876500011' });
  assert.equal(back.status, 200, back.text);
  assert.equal(back.json().sankalpa.name, 'Meera Rao');
  // The receipt carries them; the public QR check and the gate view of a ticket do not.
  const receipt = w.receipts('a').at(-1)!;
  assert.equal(receipt.sankalpa!.gothra, 'Bharadvaja');
  const check = await h.request(`/v1/public/temples/${code}/tickets/verify?token=${encodeURIComponent(receipt.qr)}`);
  assert.doesNotMatch(check.text, /Bharadvaja|Meera Rao|sankalpa/i);
});

test("the priest's list shows the details to the people allowed and to nobody else; refunded sales drop out", async () => {
  const w = await bookingWorld(); const { h } = w; const item = w.item.a;
  await configure(w, item, config);
  const day = w.slotOf(w.slot.a).date;
  const hold = await h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 1, requestKey: rk(), sk_name: 'Girija Bhat', sk_gothra: 'Vasishtha', sk_rashi: 'Kanya' });
  assert.equal(hold.status, 201, hold.text);
  const order = await w.order('a', hold.json().hold.id);
  assert.equal((await w.capture('a', order)).status, 200);
  // The administrator (EO here) reads it; the cashier does not; another temple's EO does not see this temple's details.
  const list = await h.request('/temple/seva-list?date=' + day, w.officer.a);
  assert.equal(list.status, 200, list.text);
  assert.match(list.text, /Girija Bhat/); assert.match(list.text, /Vasishtha/); assert.match(list.text, /Kanya/);
  assert.ok([403, 404].includes((await h.request('/temple/seva-list?date=' + day, w.cashier.a)).status));
  const other = await h.request('/temple/seva-list?date=' + day, w.officer.b);
  assert.doesNotMatch(other.text, /Girija Bhat/);
  assert.ok([403, 404].includes((await h.request('/temple/seva-list?date=' + day, w.reviewer)).status), 'the Ministry does not see personal details');
  // A refunded sale (its receipt is marked refunded) drops out of the list.
  w.receipts('a').at(-1)!.status = 'refunded';
  assert.doesNotMatch((await h.request('/temple/seva-list?date=' + day, w.officer.a)).text, /Girija Bhat/);
});

test('the seva ticket prints the details, in both languages for the labels; a darshan ticket without details prints none', async () => {
  const { printPage } = await import('../src/print-view.ts');
  const base = { id: 'i', institution: 'x', receiptId: 'r', bookingId: 'b', orderId: 'o', receiptNumber: 'R/1', index: 1, of: 1, number: 'T/1', registryCode: 'TR-X-000001', templeName: 'Temple',
    offeringName: 'Archana', kind: 'seva', slot: { date: '2026-12-24', start: '00:00', end: '24:00' }, unitAmountMinor: 25000, batchId: 'bb', copy: 1, copyId: 'c', qr: 'MPT1.x.y',
    copies: [{ copy: 1, copyId: 'c', source: 'original', issuedAt: '2026-12-23T05:00:00Z', issuedBy: 'p' }], issuedAt: '2026-12-23T05:00:00Z' };
  const job = (tickets: unknown[]) => ({ kind: 'original' as const, tickets: tickets as never, printedAt: '2026-12-23T05:00:00Z', printer: 'test', jobId: 'job12345', attempt: 1 });
  const withDetails = printPage(job([{ ...base, sankalpa: { name: 'Meera Rao', gothra: 'Bharadvaja', unknown: ['nakshatra'], family: ['Arjun Rao'] } }]));
  assert.match(withDetails, /Meera Rao/); assert.match(withDetails, /Gothra · ಗೋತ್ರ/); assert.match(withDetails, /Nakshatra · ನಕ್ಷತ್ರ<\/dt><dd>not known/); assert.match(withDetails, /Arjun Rao/);
  assert.doesNotMatch(printPage(job([base])), /data-ticket-sankalpa/);
  assert.doesNotMatch(withDetails, /data-qr-content="[^"]*Bharadvaja/, 'the QR never carries the details');
});
