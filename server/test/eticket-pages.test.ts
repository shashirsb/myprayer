// E-ticketing guides (src/eticket-pages.ts): one job per screen, the people who act next, the primary form lifted into the card with
// its endpoint untouched, and the rest of the page kept under "More details". Nothing here decides: the guides repeat service states.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawer } from '../src/drawer.ts';
import { assignTicketsGuide, catalogueGuide, devicesGuide, guided, itemGuide, itemState, liftForms, queueGuide, reviewGuide, slotsGuide, tillsGuide } from '../src/eticket-pages.ts';
import type { CatalogueViewer } from '../src/eticket-pages.ts';
import type { CatalogueEntry, Tariff } from '../src/ticketing.ts';

const people = {
  'executive-officer': [{ name: 'Rajesh Hebbar', phone: '9000020001', login: 'syn-rajesh-hebbar' }],
  'ticketing-supervisor': [{ name: 'Vidya Rao', phone: '9000020003', login: 'syn-vidya-rao', you: true }],
  'catalogue-reviewer': [{ name: 'Om Prakash', phone: '9000010015', login: 'syn-om-prakash' }],
};
const tariff = (approved: boolean, id = 't1'): Tariff => ({ id, institution: 'syn-t', jurisdiction: 'syn-dist-1', itemId: 'i1', amountMinor: 10000, effectiveOn: '2026-12-20', proposedBy: 'syn-vidya-rao',
  proposedAt: '2026-12-14T10:00:00.000Z', proposalReason: 'Opening price', ...(approved ? { approval: { by: 'syn-rajesh-hebbar', at: '2026-12-14T11:00:00.000Z', reason: 'Fine' } } : {}) } as Tariff);
const entry = (tariffs: Tariff[], review?: 'draft' | 'submitted' | 'approved' | 'rejected'): CatalogueEntry => ({
  id: 'i1', institution: 'syn-t', jurisdiction: 'syn-dist-1', kind: 'darshan', name: 'Special darshan', source: 'local', tariffs,
  effectiveTariffId: tariffs.find(t => t.approval)?.id ?? null,
  review: review ? { status: review, history: review === 'rejected' ? [{ action: 'reject', by: 'syn-om-prakash', at: '2026-12-14T12:00:00.000Z', reason: 'Name the seva' }] : [] } : undefined } as CatalogueEntry);
const supervisor: CatalogueViewer = { role: 'ticketing-supervisor', eoFinal: true, propose: true, approve: () => false, submit: false };
const officer: CatalogueViewer = { role: 'executive-officer', eoFinal: true, propose: false, approve: () => true, submit: true, manageDevices: false };
const today = '2026-12-14';

test('the item guide follows the offering through price, Ministry approval and slots, for both people', () => {
  const noPrice = itemState(entry([]), today);
  assert.equal(itemGuide(noPrice, supervisor, true, false).title, 'Set the price for Special darshan');
  assert.deepEqual(itemGuide(noPrice, supervisor, true, false).forms, [/action="\/v1\/ticketing\/tariffs"/]);
  assert.equal(itemGuide(noPrice, officer, true, false).state, 'waiting');
  const pending = itemState(entry([tariff(false)]), today);
  assert.equal(itemGuide(pending, officer, true, false).title, 'Approve the ₹100.00 price for Special darshan');
  assert.equal(itemGuide(pending, supervisor, true, false).who?.[0].roles[0], 'executive-officer');
  const approved = itemState(entry([tariff(true)], 'draft'), today);
  assert.equal(itemGuide(approved, officer, true, true).title, 'Send Special darshan to the Ministry for approval');
  assert.deepEqual(itemGuide(approved, officer, true, true).forms, ['submit']);
  assert.match(itemGuide(itemState(entry([tariff(true)], 'rejected'), today), officer, true, true).lead, /Name the seva/);
  const sent = itemState(entry([tariff(true)], 'submitted'), today);
  assert.equal(itemGuide(sent, officer, true, false).who?.[0].roles[0], 'catalogue-reviewer');
  const listed = itemState(entry([tariff(true)], 'approved'), today, { eligible: true, reasons: [], tariff: tariff(true) }, 0);
  assert.equal(itemGuide(listed, supervisor, true, false).title, 'Add time slots for Special darshan');
  const ready = itemState(entry([tariff(true)], 'approved'), today, { eligible: true, reasons: [], tariff: tariff(true) }, 2);
  assert.equal(itemGuide(ready, officer, true, false).state, 'done');
  assert.equal(itemGuide(ready, officer, true, false).steps?.filter(s => s.state === 'done').length, 5);
  assert.equal(itemGuide(noPrice, supervisor, false, false).state, 'blocked');
});

test('the catalogue guide picks the item that needs this person first', () => {
  assert.equal(catalogueGuide([], supervisor, true).title, 'Add your first darshan or seva');
  assert.equal(catalogueGuide([], officer, true).state, 'waiting');
  assert.equal(catalogueGuide([], officer, false).state, 'blocked');
  const pending = itemState(entry([tariff(false)]), today);
  assert.equal(catalogueGuide([pending], officer, true).title, 'Approve the ₹100.00 price for Special darshan');
  assert.equal(catalogueGuide([pending], supervisor, true).state, 'waiting');
});

test('guided() lifts the named form into the card unchanged and keeps the rest of the page', () => {
  const body = '<p class="note">About this page.</p><form data-drawer-form data-form="slot-create" action="/v1/ticketing/slots" method="post"><input name="date"><button type="submit">Add slot</button></form><table data-slots></table>';
  const panel = guided(drawer({ id: 'x', title: 'Slots', close: '/temple', body }), { id: 'slots', kicker: 'E-ticketing', state: 'now', title: 'Add the first time slot', lead: 'Date and time.', forms: ['slot-create'], more: 'open', moreLabel: 'All slots', who: [{ heading: 'Who approves', roles: ['executive-officer'] }] }, people);
  const html = panel.options.body;
  assert.equal(liftForms(body, ['slot-create']).lifted.length, 1);
  assert.match(html, /class="eticket-path guide-card" data-guide="slots:now"/);
  assert.match(html, /<div class="path-act"><form data-drawer-form data-form="slot-create" action="\/v1\/ticketing\/slots" method="post">/);
  assert.match(html, /Rajesh Hebbar[^]*Call 90000 20001/);
  assert.match(html, /<details class="path-more guide-more" open><summary>All slots<\/summary><div class="path-more-body"><p class="note">About this page.<\/p><table data-slots><\/table><\/div><\/details>/);
  assert.equal((html.match(/<form/g) ?? []).length, 1, 'the form is moved, not copied');
  assert.equal(panel.options.title, 'Slots');
});

test('queues, tills, devices and the Ministry review say whose turn it is', () => {
  assert.equal(queueGuide({ id: 'r', kicker: 'k', pending: 2, canDecide: true, what: 'refund request', whats: 'refund requests', decider: 'executive-officer', asker: ['cashier'] }).title, 'Decide 2 refund requests');
  assert.equal(queueGuide({ id: 'r', kicker: 'k', pending: 1, canDecide: false, what: 'refund request', whats: 'refund requests', decider: 'executive-officer', asker: ['cashier'] }).who?.[0].roles[0], 'executive-officer');
  assert.equal(queueGuide({ id: 'r', kicker: 'k', pending: 0, canDecide: true, what: 'refund request', whats: 'refund requests', decider: 'executive-officer', asker: ['cashier'] }).state, 'done');
  assert.equal(tillsGuide({ canIssue: false, canDecide: false, ownStatus: 'issued', openCount: 0, issueAvailable: false, waitingReceive: 0, waitingReview: 0 }, 'syn-counter-01').title, 'Count your opening cash');
  assert.deepEqual(tillsGuide({ canIssue: true, canDecide: false, openCount: 0, issueAvailable: true, waitingReceive: 0, waitingReview: 0 }).forms, ['till-issue']);
  assert.deepEqual(devicesGuide({ counters: 0, activePrinters: 0, unassignedActive: 0, countersWithoutPrinter: [], canRegister: true, canManage: false }).forms, ['counter-register']);
  const assign = devicesGuide({ counters: 1, activePrinters: 0, unassignedActive: 1, countersWithoutPrinter: ['Counter 1'], canRegister: false, canManage: true });
  assert.equal(assign.state, 'now'); assert.equal(assign.more, 'plain'); assert.equal(assign.forms, undefined);   // the assign form stays beside its printer, in the Printers tab
  assert.deepEqual(assign.action, { href: '#printers', label: 'Open the Printers tab' });
  assert.equal(devicesGuide({ counters: 1, activePrinters: 1, unassignedActive: 0, countersWithoutPrinter: [], canRegister: true, canManage: true }).state, 'done');
  const review = reviewGuide('Special darshan', 'Sri Vishnuvardhana Temple', true, 'Submitted');
  assert.deepEqual([review.forms, review.back], [['approve'], ['reject']]);
  assert.equal(reviewGuide('Special darshan', 'Sri Vishnuvardhana Temple', false, 'Approved by Ministry').state, 'done');
});

// Shashi's walk-through (2026-12-15): the supervisor finished slots, but no counter existed and "Choose which counter sells it" led to the
// milestone list. The setup guides now send them to register a counter first, and an item waiting only for switch-on says so.
test('with no counter registered, the setup guides send the supervisor to register one', () => {
  const manager: CatalogueViewer = { ...supervisor, manageDevices: true, counters: 0 };
  const withCounter: CatalogueViewer = { ...manager, counters: 1 };
  const waitingSwitchOn = itemState(entry([tariff(true)], 'approved'), today, { eligible: false, reasons: ['module_not_active'], tariff: tariff(true) }, 1);
  const item = itemGuide(waitingSwitchOn, manager, true, false);
  assert.equal(item.title, 'Special darshan is ready for switch-on');
  assert.deepEqual(item.action, { href: '/temple/counters', label: 'Create a counter' });
  assert.deepEqual(itemGuide(waitingSwitchOn, withCounter, true, false).action, { href: '/temple/counter/tickets', label: 'Choose which counter sells it' });
  assert.equal(itemGuide(waitingSwitchOn, officer, true, false).state, 'waiting');
  // The list counts open slots: an item with slots no longer asks for slots.
  const list = catalogueGuide([waitingSwitchOn], manager, true);
  assert.equal(list.title, 'Special darshan is ready for switch-on');
  assert.equal(list.action?.href, '/temple/counters');
  const noSlots = itemState(entry([tariff(true)], 'approved'), today, { eligible: false, reasons: ['module_not_active'], tariff: tariff(true) }, 0);
  assert.equal(catalogueGuide([noSlots], manager, true).title, 'Add time slots for Special darshan');
  // Another listing gap (not the switch-on) still points at the listing requirements.
  const other = itemState(entry([tariff(true)], 'approved'), today, { eligible: false, reasons: ['module_not_active', 'kind_not_enabled'], tariff: tariff(true) }, 1);
  assert.equal(itemGuide(other, manager, true, false).title, 'Special darshan is approved but not listed yet');
  assert.equal(slotsGuide('Special darshan', 1, true, true, manager).action?.href, '/temple/counters');
  assert.equal(slotsGuide('Special darshan', 1, true, true, withCounter).action?.href, '/temple/counter/tickets');
  assert.equal(slotsGuide('Special darshan', 1, true, true, supervisor).action, undefined);
});

test('the assign-tickets page with no counter: the registrar registers one, anyone else is told who does', () => {
  const own = assignTicketsGuide(null, null, 0, true);
  assert.equal(own.state, 'now');
  assert.deepEqual(own.action, { href: '/temple/counters', label: 'Create a counter' });
  const other = assignTicketsGuide(null, null, 0, false);
  assert.equal(other.state, 'waiting');
  assert.equal(other.who?.[0].roles[0], 'ticketing-administrator');
  assert.equal(assignTicketsGuide(null, null, 2, true).title, 'Choose a counter');
});

// Shashi's laptop (2026-12-15): Vidya Rao's ticketing supervisor grant was issued before device registration moved to that role, so the
// devices page told her that the ticketing supervisor (herself) registers counters. It now says why and names who can act.
test('a ticketing supervisor whose older grant cannot register counters is told why and who can act', () => {
  const base = { counters: 0, activePrinters: 0, unassignedActive: 0, countersWithoutPrinter: [], canRegister: false, canManage: true };
  const registrars = [{ name: 'Vidya Rao', you: true, role: 'ticketing-supervisor' }, { name: 'Naveen Kamath', phone: '9000020009', role: 'device-support' }];
  const own = devicesGuide({ ...base, role: 'ticketing-supervisor', registrars });
  assert.equal(own.title, 'Your grant cannot register counters yet');
  assert.match(own.lead, /reissue/);
  assert.equal(own.who?.[0].people?.[0].name, 'Naveen Kamath');
  assert.equal(own.who?.at(-1)?.roles[0], 'access-administrator');
  const cashier = devicesGuide({ ...base, canManage: false, role: 'cashier', registrars });
  assert.equal(cashier.title, 'No counter registered yet');
  assert.equal(cashier.who?.[0].roles[0], 'device-support');
  assert.equal(devicesGuide({ ...base, canRegister: true, role: 'ticketing-supervisor' }).title, 'Register the first counter');
});
