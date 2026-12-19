// Counter page: cashiers hold places from the page; the server rules (scope, capacity, expiry, idempotency) are the existing ones.
// Synthetic data, in-memory demo stores.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoCatalogueReviewer, demoLogin, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { currentSubmission } from '../src/offerings.ts';
import { localDay } from '../src/ticketing.ts';
import { cashierWork } from '../src/counter-view.ts';
import { harness } from './demo-harness.ts';

async function world() {
  const h = await harness({ startAt: Date.parse('2026-12-13T04:00:00+05:30') });
  await h.enable('syn-temple-a', 'active', ['darshan', 'seva']);
  await h.enable('syn-temple-b', 'configuring', ['darshan', 'seva']);
  await h.enable('syn-temple-b', 'active', ['darshan', 'seva']);
  const day = (offset: number) => localDay(new Date(h.clock().getTime() + offset * 86400_000));
  const officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
  const admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  const reviewer = await h.signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-1');
  const offering = async (t: 'a' | 'b', name: string, amount: string) => {
    const item = (await h.request('/v1/ticketing/items', officer[t], { name, kind: 'darshan' })).json().item.id as string;
    const proposed = await h.request('/v1/ticketing/tariffs', officer[t], { item, amount, effectiveOn: day(0), reason: 'Synthetic rate' });
    assert.equal((await h.request('/v1/ticketing/tariffs/approve', admin[t], { tariff: proposed.json().tariff.id, reason: 'Synthetic decision' })).status, 200);
    await h.request('/v1/catalogue/offerings/submit', officer[t], { item, reason: 'Synthetic submission' });
    assert.equal((await h.request('/v1/catalogue/offerings/review', reviewer, { item, decision: 'approve', reason: 'Synthetic review',
      submission: currentSubmission(h.ticketingStore.items.get(item)!) })).status, 200);
    return item;
  };
  const slot = async (t: 'a' | 'b', item: string, capacity: number, start = '06:00') => {
    const created = await h.request('/v1/ticketing/slots', officer[t], { item, date: day(0), start, end: start.replace(/^0(\d)/, (_, d) => '0' + (Number(d) + 1)), capacity: String(capacity) });
    assert.equal(created.status, 201, created.text);
    return created.json().slot.id as string;
  };
  const keys = (html: string) => [...html.matchAll(/name="requestKey" value="([^"]+)"/g)].map(m => m[1]);
  return { h, day, offering, slot, keys };
}

test('counter page: cashiers see only their own temple\'s open slots with remaining places and a hold form; other roles are refused or get the lookup only', async () => {
  const w = await world();
  const { h } = w;
  const a = await w.offering('a', 'Counter Darshan A', '40'), b = await w.offering('b', 'Counter Darshan B', '70');
  const slotA = await w.slot('a', a, 3), slotB = await w.slot('b', b, 5);
  const cashier = await h.signIn(demoLogin, 'cashier@temple-a');
  const page = await h.request('/temple/counter', cashier);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-counter-slots/);
  assert.match(page.text, new RegExp(`data-slot="${slotA}"`));
  assert.doesNotMatch(page.text, new RegExp(slotB), 'another temple\'s slot is not listed');
  assert.match(page.text, /<span data-remaining>3<\/span> of 3/);
  assert.equal(w.keys(page.text).length, 1, 'one hold form with a request key per open slot');
  assert.notEqual(w.keys(page.text)[0], w.keys((await h.request('/temple/counter', cashier)).text)[0], 'each page load mints a new key');
  assert.ok((await h.events()).some(e => e.action === 'ticketing.counter.read' && e.outcome === 'allowed' && e.institution === 'syn-temple-a'), 'the board read is evidenced');

  // A ticketing supervisor (lookup, no ticket.issue) keeps the lookup form and cannot hold; gate staff have no counter page.
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const lookup = await h.request('/temple/counter', supervisor);
  assert.equal(lookup.status, 200);
  assert.match(lookup.text, /data-hold-lookup/);
  assert.doesNotMatch(lookup.text, /data-counter-slots/);
  const refused = await h.request('/v1/ticketing/holds', supervisor, { slot: slotA, quantity: 1, requestKey: 'sup-key-0001' });
  assert.equal(refused.status, 403);
  assert.ok((await h.events()).some(e => e.action === 'ticketing.hold.create' && e.outcome === 'denied' && e.reason === 'permission_denied'));
  const gate = await h.signIn(demoSecondCounter, 'gate-verifier@temple-a@gate-02');
  assert.equal((await h.request('/temple/counter', gate)).status, 404);
  // Another temple's cashier cannot hold this temple's slot (answers like a missing one) and does not see it.
  const cashierB = await h.signIn(demoLogin, 'cashier@temple-b');
  assert.equal((await h.request('/v1/ticketing/holds', cashierB, { slot: slotA, quantity: 1, requestKey: 'other-temple-01' })).status, 403);
  assert.doesNotMatch((await h.request('/temple/counter', cashierB)).text, new RegExp(slotA));
});

test('counter page: a hold from the page form opens the hold; a retried submission returns the same hold; concurrent holds never oversell', async () => {
  const w = await world();
  const { h } = w;
  const a = await w.offering('a', 'Counter Seva', '25');
  const slotA = await w.slot('a', a, 3);
  const cashier = await h.signIn(demoLogin, 'cashier@temple-a');
  const [key] = w.keys((await h.request('/temple/counter', cashier)).text);
  const first = await h.request('/v1/ticketing/holds', cashier, { slot: slotA, quantity: '2', requestKey: key });
  assert.equal(first.status, 201, first.text);
  assert.equal(first.json().drawerUrl, '/temple/counter/holds/' + first.json().hold.id);
  const retried = await h.request('/v1/ticketing/holds', cashier, { slot: slotA, quantity: '2', requestKey: key });
  assert.equal(retried.status, 200);
  assert.deepEqual([retried.json().hold.id, retried.json().replayed], [first.json().hold.id, true]);
  assert.equal(h.slotStore.slotsById.get(slotA)!.held, 2, 'the retry held nothing more');
  const changed = await h.request('/v1/ticketing/holds', cashier, { slot: slotA, quantity: '1', requestKey: key });
  assert.equal(changed.json().error, 'request_key_reused');
  assert.match((await h.request('/temple/counter', cashier)).text, /<span data-remaining>1<\/span> of 3/);
  assert.match((await h.request(first.json().drawerUrl, cashier)).text, /<h1[^>]*>Sale /);

  // Five cashiers' forms race for the single remaining place: exactly one succeeds; the rest are refused and evidenced.
  const raced = await Promise.all(Array.from({ length: 5 }, (_, i) => h.request('/v1/ticketing/holds', cashier, { slot: slotA, quantity: '1', requestKey: 'race-key-000' + i })));
  assert.deepEqual(raced.map(r => r.status).sort(), [201, 409, 409, 409, 409]);
  assert.ok(raced.filter(r => r.status === 409).every(r => r.json().error === 'slot_sold_out'));
  const s = h.slotStore.slotsById.get(slotA)!;
  assert.equal(s.held + (s.booked ?? 0), 3, 'held + booked never exceeds capacity');
  assert.match((await h.request('/temple/counter', cashier)).text, /Sold out/);
});

test('counter page: an expired hold is flagged, cannot be released, and its places return when the next hold reclaims them; release from the page returns places once', async () => {
  const w = await world();
  const { h } = w;
  const a = await w.offering('a', 'Counter Expiry', '10');
  const slotA = await w.slot('a', a, 2);
  const cashier = await h.signIn(demoLogin, 'cashier@temple-a');
  const one = (await h.request('/v1/ticketing/holds', cashier, { slot: slotA, quantity: '2', requestKey: 'expiry-key-01' })).json().hold;
  assert.match((await h.request('/temple/counter', cashier)).text, /data-form="hold-release"/);
  h.advance(11 * 60_000);
  const after = await h.request('/temple/counter', cashier);
  assert.match(after.text, /Expired, places return at the next sweep/);
  assert.doesNotMatch(after.text, /data-form="hold-release"/, 'no release form for an expired hold');
  // The next hold on the slot reclaims the expired places first (exactly once), then holds.
  const next = await h.request('/v1/ticketing/holds', cashier, { slot: slotA, quantity: '2', requestKey: 'expiry-key-02' });
  assert.equal(next.status, 201, next.text);
  assert.equal(h.slotStore.holdsById.get(one.id)!.status, 'expired');
  assert.equal((await h.events()).filter(e => e.action === 'ticketing.hold.expire' && e.record === one.id).length, 1);
  assert.equal((await h.request('/v1/ticketing/holds/release', cashier, { hold: one.id, reason: 'Too late' })).json().error, 'hold_not_active');
  // Release from the page form: places return once, the page is the redirect target, and a repeat is refused.
  const released = await h.request('/v1/ticketing/holds/release', cashier, { hold: next.json().hold.id, reason: 'Devotee left' });
  assert.deepEqual([released.status, released.json().drawerUrl], [200, '/temple/counter']);
  assert.equal(h.slotStore.slotsById.get(slotA)!.held, 0);
  assert.equal((await h.request('/v1/ticketing/holds/release', cashier, { hold: next.json().hold.id, reason: 'Again' })).status, 409);
  assert.equal(h.slotStore.slotsById.get(slotA)!.held, 0, 'capacity returned exactly once');
});

test('staff and roster page: shown to roster and lifecycle roles only; synthetic staff store is connected', async () => {
  const h = await harness();
  const admin = await h.signIn(demoLogin, 'access-administrator@temple-a');
  const page = await h.request('/temple/staff', admin);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /data-roster-unavailable/);
  assert.match(page.text, /id="roster-requests"/);
  assert.match(page.text, /data-roster-staff/);
  assert.match((await h.request('/temple', admin)).text, /href="\/temple\/staff"/, 'the Identity & Access group links the page');
  const cashier = await h.signIn(demoLogin, 'cashier@temple-a');
  assert.equal((await h.request('/temple/staff', cashier)).status, 404);
  assert.doesNotMatch((await h.request('/temple', cashier)).text, /href="\/temple\/staff"/);
});

test('cashier guidance distinguishes assignment, availability, printer, permission and pending-sale states', () => {
  const board = { today:'2026-12-14', slots:[], holds:[], holdSeconds:300, printer:true };
  const base = { temple:'A', station:'syn-counter-03', cashier:'Arjun Rao', refunds:false, tills:false, closing:false,
    devices:'Anita & Co', scheduler:'Vijay', cash:{required:false,till:null} };
  const view = (changes: Partial<NonNullable<Parameters<typeof cashierWork>[0]['board']>>) =>
    cashierWork({...base,board:{...board,...changes}});
  assert.match(view({}), /A · Counter 3/);
  assert.doesNotMatch(view({}), /syn-counter-03/);
  assert.match(view({needsPrintEnrollment:true}),/Staff photo needed to print.*Staff administrator to add your photo in Users &amp; Roles/);
  assert.doesNotMatch(view({needsPrintEnrollment:true}),/Ready to sell/);
  assert.match(view({station:'East entrance'}), /A · East entrance/);
  assert.match(view({issue:'tickets'}),/No tickets assigned.*Anita &amp; Co.*Request ticket access/);
  assert.match(view({issue:'full'}),/slots are full.*Vijay/);
  assert.match(view({counterDisabled:true}),/Counter disabled/);
  assert.match(view({printer:false}),/Printer assignment needed.*Request printer help/);
  assert.doesNotMatch(view({printer:false}),/Ready to sell|Printer offline|href="\/temple\/refunds"/);
  assert.match(cashierWork({...base,station:undefined}),/No counter assigned/);
  assert.match(cashierWork({...base,setup:true}),/View setup status/);
  const hold = {id:'other',name:'Darshan',quantity:1,totalMinor:5000,expiresAt:'',expired:false,createdBy:'someone',slot:{date:'',start:'',end:''}};
  const resume = view({holds:[hold,{...hold,id:'expired',mine:true,expired:true},{...hold,id:'my-sale',mine:true}]});
  assert.match(resume,/holds\/my-sale.*Resume sale/);
  assert.doesNotMatch(resume,/holds\/(other|expired)/);
});

test('Open counter guides one action, names the approver and explains missing tickets', () => {
  const base = { temple:'A', station:'syn-counter-03', cashier:'Arjun Rao', refunds:false, tills:false, closing:false,
    support:'Support & Team', cash:{required:false,till:null} };
  const board = { today:'2026-12-14', slots:[{slot:'1',name:'Special Darshan',kind:'darshan',date:'2026-12-14',
    start:'06:00',end:'08:00',capacity:10,remaining:4,unitAmountMinor:5000}], holds:[], holdSeconds:300, printer:true };
  const pending = cashierWork({...base,setup:true,setupState:'awaiting_approval',approver:'A & B'});
  assert.match(pending,/Step 1 of 5.*Pending Ministry approval.*A &amp; B/);
  assert.doesNotMatch(pending,/Sell tickets|Request opening cash/);
  const offline = cashierWork({...base,board:{...board,printerState:'offline'}});
  assert.match(offline,/Step 4 of 5.*Print agent has not checked in.*Support &amp; Team/);
  assert.doesNotMatch(offline,/Ready to sell|Sell by UPI/);
  const ready = cashierWork({...base,board:{...board,printerState:'online',missing:['Other <seva> — no approved price is in effect today.']}});
  assert.match(ready,/Ready to sell.*Counter 3 — Special Darshan.*Sell tickets/);
  assert.match(ready,/Why are some tickets missing.*Other &lt;seva&gt;.*approved price/);
  assert.doesNotMatch(ready,/syn-counter|Step [1-5] of 5/);
});

test('a restricted counter reports a missing price even with an unrelated open slot', async () => {
  const {h,offering,slot} = await world();
  const first = await offering('a','Morning Archana','40');
  const second = await offering('a','Other Darshan','50');
  await slot('a',first,8);
  await slot('a',second,8,'07:00');
  const counter = await h.devices.counter('syn-temple-a','syn-counter-01');
  assert.ok(counter);
  counter.offeringIds = [first];
  const prices = h.ticketingStore.revisions.bind(h.ticketingStore);
  h.ticketingStore.revisions = async item => item.id === first ? [] : prices(item);
  const cashier = await h.signIn(demoLogin,'cashier@temple-a');
  const work = async () => (await h.request('/temple/counter/work',cashier)).text;
  const blocked = await work();
  assert.match(blocked,/Morning Archana — no approved price is in effect today/);
  assert.doesNotMatch(blocked,/No tickets assigned|Other Darshan/);
  counter.offeringIds = [first,second];
  const partial = await work();
  assert.match(partial,/Other Darshan/);
  assert.match(partial,/Why are some tickets missing.*Morning Archana/);
});
