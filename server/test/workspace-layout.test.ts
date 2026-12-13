import assert from 'node:assert/strict';
import test from 'node:test';
import { counterPage } from '../src/counter-view.ts';
import { districtsPanel, ministryNav, ministryOverview } from '../src/ministry.ts';
import { drawer } from '../src/drawer.ts';
import { shell, scheduleNav, table } from '../src/layout.ts';
import { ticketingDrawer } from '../src/ticketing-drawer.ts';
import type { CatalogueEntry, Tariff } from '../src/ticketing.ts';

test('shared work pages use the assigned navigation and module artwork in both workspaces', () => {
  for (const workspace of ['temple', 'ministry'] as const) {
    const current = workspace === 'temple' ? '/temple/donations' : '/ministry/registry';
    const label = workspace === 'temple' ? 'Donations' : 'Registry';
    const main = drawer({ id: 'title', title: label, actions: '<button>New record</button>', body: '<h3>Records</h3>', close: current }).page();
    const html = shell({ current, main, title: label, context: { workspace, workspaceLabel: workspace, role: 'Reader', place: 'Demo' },
      nav: [{ id: 'assigned', label, icon: 'overview', href: current }] });
    assert.match(html, /class="page-head has-art"/);
    assert.ok(html.includes('</header><div class="page-actions"><button>New record</button></div><div class="page-body"'));
    assert.match(html, /data-palette-open aria-label="Search or jump to…"/);
    assert.ok(html.includes(`href="${current}" aria-current="page"`));
    assert.ok(!html.includes(workspace === 'temple' ? '/ministry/registry' : '/temple/donations'));
  }
});

test('tariff cards separate history, current, pending and future rates without granting actions', () => {
  const base: Tariff = { institution: 'lotus', id: 'current', itemId: 'a', amountMinor: 50000, effectiveOn: '2026-12-11',
    proposedBy: 'test', proposedAt: '2026-12-01', proposalReason: 'Review <reason>', proposalEventId: 'e',
    approval: { by: 'reviewer', at: '2026-12-02', reason: 'Reviewed', authorityReference: 'test' } };
  const item: CatalogueEntry = { institution: 'lotus', id: 'a', name: 'Lotus Archana', kind: 'seva', effectiveTariffId: base.id,
    tariffs: [{ ...base, id: 'old', effectiveOn: '2026-11-01', amountMinor: 35000 },
      { ...base, id: 'pending', approval: undefined, amountMinor: 50100 }, base,
      { ...base, id: 'future', effectiveOn: '2027-01-01', amountMinor: 60000 }] };
  const render = (permissions: string[]) => ticketingDrawer('Lotus', permissions, [item], 'catalogue', 'a')!.page();
  const dated = (day: string) => ticketingDrawer('Lotus', ['tariff.approve', 'tariff.propose'], [item], 'catalogue', 'a', null, false, undefined, day)!.page();
  assert.match(dated('2026-12-11'), /Approve tariff/);
  const overdue = dated('2026-12-12');
  assert.match(overdue, /₹501.00.*Effective date passed/s);
  assert.match(overdue, /min="2026-12-12"/);
  assert.doesNotMatch(overdue, /Approve tariff|Awaiting approval|Pending Proposal/);
  const list = ticketingDrawer('Lotus', [], [item, { ...item, id: 'b', tariffs: [], effectiveTariffId: null }], 'catalogue', null)!.page();
  assert.match(list, /data-step-next.*Active tariffs.*1 of 2 items/s);
  assert.match(list, /href="#items"><strong>Booking slots/);
  assert.match(list, /items\/b\/slots/);
  const reader = render([]);
  assert.match(reader, /<details class="tariff-history">.*₹350.00.*<\/details>/s);
  assert.match(reader, /Tariffs \(Current &amp; Pending\)/);
  const active = ticketingDrawer('Lotus', [], [{ ...item, tariffs: [base] }], 'catalogue', 'a')!.page();
  assert.match(active, /Current Effective Tariff<\/h3>.*Active.*₹500.00.*Effective 2026-12-11 · IST.*Reviewed/s);
  assert.doesNotMatch(active, /Current &amp; Pending|Awaiting approval/);
  const cards = reader.split('class="tariff-grid"')[1];
  assert.match(cards, /Current Effective Tariff.*₹500.00.*Pending Proposal.*₹501.00.*Approved Tariff.*₹600.00/s);
  assert.doesNotMatch(cards, /₹350.00|<form|<reason>/);
  assert.match(cards, /Review &lt;reason&gt;/);
  assert.match(render(['tariff.propose']), /Submit proposal/);
  assert.doesNotMatch(render(['tariff.propose']), /Approve tariff/);
  assert.match(render(['tariff.approve']), /Approve tariff/);
  assert.doesNotMatch(render(['tariff.approve']), /Submit proposal/);
});

test('schedule controls show the selected IST range and keep navigation inside the same module', () => {
  for (const [path, kind] of [['/temple/rituals', 'calendar'], ['/temple/sanitation', 'sanitation']] as const) {
    const html = scheduleNav(path, kind, '2026-12-29', '2027-01-04', '2026-12-22', '2027-01-05');
    assert.ok(html.includes(`href="${path}?from=2026-12-22" data-${kind}-prev`));
    assert.ok(html.includes(`href="${path}" data-${kind}-today`));
    assert.ok(html.includes(`href="${path}?from=2027-01-05" data-${kind}-next`));
    assert.ok(html.includes(`method="get" action="${path}"`));
    assert.match(html, /29 Dec 2026 – 4 Jan 2027/);
    assert.match(html, /name="from" required value="2026-12-29"/);
  }
});

test('phone records retain field names and leave editable and irregular tables alone', () => {
  const render = (row: string[]) => table({caption: 'Fees & slots', head: ['Name', 'Fee "INR"', 'Time', ''], rows: [row], empty: 'Empty'});
  const html = render(['Seva', '500', '8 am', '<a href="/slots">Slots</a>']);
  assert.match(html, /record-toggle/);
  assert.match(html, /data-field="Fee &quot;INR&quot;"/);
  assert.match(html, /data-field="Actions"/);
  assert.doesNotMatch(render(['Seva', '500', '8 am', '<form></form>']), /record-toggle/);
  assert.doesNotMatch(render(['Seva']), /record-toggle/);
});

test('Ministry search finds assigned pages and omits destinations outside the navigation model', () => {
  const profile = { role: 'reviewer', institution: 'local', permissions: ['oversight.jurisdiction.read'] };
  const nav = ministryNav(profile, { districts: true, registry: false, onboard: false, catalogue: false,
    publish: false, review: false, oversight: true, amenities: true });
  const all = ministryOverview(profile, true, nav);
  assert.match(all, /href="\/ministry\/amenities"/);
  assert.doesNotMatch(all, /href="\/ministry\/registry"/);
  const search = ministryOverview(profile, true, nav, 'flags government');
  assert.match(search, /href="\/ministry\/oversight\/flags"/);
  assert.doesNotMatch(search, /href="\/ministry\/amenities"/);
  assert.match(ministryOverview(profile, true, nav, '<script>'), /value="&lt;script&gt;"/);
});

test('district filters count affected temples and show only the requested records', () => {
  const profile = { role: 'reviewer', institution: 'local', permissions: [] };
  const common = { institution: 'local', jurisdiction: 'district', stateScope: 'state' };
  const records = [{ ...common, id: 'a', name: 'Temple A', inspection: 'Due' as const, exceptions: 0 },
    { ...common, id: 'b', name: 'Temple B', inspection: 'Current' as const, exceptions: 3 }];
  const due = districtsPanel(profile, records, 'due').page();
  assert.match(due, /Temple A/);
  assert.doesNotMatch(due, /Temple B/);
  const exceptions = districtsPanel(profile, records, 'exceptions').page();
  assert.match(exceptions, /<strong>1<\/strong> Temples with exceptions/);
  assert.match(exceptions, /Temple B/);
  assert.doesNotMatch(exceptions, /Temple A/);
});

test('counter excludes sold-out slots and expired holds from actionable totals', () => {
  const slot = { name: 'Archana', kind: 'seva', date: '2026-12-13', start: '09:00', end: '10:00', capacity: 20, unitAmountMinor: 50000 };
  const html = counterPage('Lotus', { today: slot.date, holdSeconds: 600, slots: [
    { ...slot, slot: 'a', remaining: 0 }, { ...slot, slot: 'b', remaining: 12 }],
    holds: [{ id: 'expired', quantity: 1, totalMinor: 50000, createdBy: 'staff', name: 'Archana',
      slot, expired: true, expiresAt: '2026-12-13T00:00:00Z' }] }, true).page();
  assert.match(html, /<strong>1<\/strong> Slots with places/);
  assert.match(html, /<strong>12<\/strong> Places remaining/);
  assert.match(html, /<strong>0<\/strong> Active holds/);
  assert.match(html, /data-field="Hold places"/);
  assert.doesNotMatch(html, /hold-release|option value="11"/);
  assert.ok(html.indexOf('data-hold-lookup') < html.indexOf('data-counter-slots'));
});

test('public ticket actions reflect the selected day and keep ticket recovery available', async () => {
  const { ticketsPage } = await import('../src/devotee-public.ts');
  const date = '2026-12-13';
  const slot = { slot: 'slot', name: 'Archana', kind: 'seva', start: '09:00', end: '10:00', remaining: 2, onlineRemaining: 1, amountMinor: 50000 };
  const page = (slots: typeof slot[], open = true) => ticketsPage({
    temple: { registryCode: 'lotus', name: 'Lotus' }, date, open, slots,
    rules: { maxPerBooking: 6, groupMax: 30, freeCategories: [], maxFreePerBooking: 0, holdMinutes: 10, childAgeLimit: 5, proofAtGate: false, policy: 'pilot' },
  }, [date, '2026-12-14'], true);
  const empty = page([]);
  assert.match(empty, /aria-current="date"/);
  assert.match(empty, /data-no-slots/);
  assert.match(empty, /data-form="recover"/);
  assert.doesNotMatch(empty, /data-form="(book|waitlist|pay)"/);
  assert.doesNotMatch(page([slot], false), /data-form="(book|waitlist|pay)"/);
  assert.match(page([slot]), /data-form="book"/);
  assert.doesNotMatch(page([slot]), /data-form="waitlist"/);
  const full = page([{ ...slot, onlineRemaining: 0 }]);
  assert.match(full, /data-form="waitlist"/);
  assert.match(full, /data-form="pay"/);
  assert.doesNotMatch(full, /data-form="book"/);
});

test('public services show only bookable choices and keep payment controls behind their result', async () => {
  const { amenityBookingPage, staysPage, givingPage } = await import('../src/devotee-public.ts');
  const temple = { name: 'Lotus', registryCode: 'lotus' };
  const today = '2026-12-12';
  const amenities = { temple, day: today, open: true, rules: { maxPersons: 5, lastDay: '2026-12-19', notices: false, policy: 'pilot' },
    halls: [{ id: 'h', name: 'Hall', location: 'North', slots: [{ start: '10:00', free: 0 }] }],
    services: [{ id: 's', name: 'Vehicle service', vehicleClasses: ['car'], amountMinor: 1000, left: 0 }] };
  const full = amenityBookingPage(amenities, today);
  assert.doesNotMatch(full, /data-form="amenity-(tonsure|vehicle)"/);
  assert.match(full, /data-service-date="day".*max="2026-12-19"/);
  amenities.halls[0].slots.push({ start: '11:00', free: 2 });
  const open = amenityBookingPage(amenities, today);
  assert.match(open, /data-slot-free="11:00:2" data-limit="2"/);
  assert.doesNotMatch(open, /data-slot-free="10:00:0"/);
  assert.match(open, /class="service-result" hidden>.*data-form="amenity-status"/);
  assert.doesNotMatch(amenityBookingPage({ ...amenities, day: '2026-12-20' }, today), /data-form="amenity-tonsure"/);
  const meal = { slot: 'lunch', offering: 'Lunch', unit: 'plate', charge: 'paid', priceMinor: 2500, window: '12:00', remaining: 0, perCouponLimit: 4 };
  const stay = { temple, rooms: null, meals: { date: today, slots: [meal] }, simulator: true,
    rules: { maxNights: 3, maxRooms: 2, maxCoupons: 10, notices: false, policy: 'pilot' } };
  assert.doesNotMatch(staysPage(stay, today), /data-form="stays-meal"/);
  meal.remaining = 8;
  assert.match(staysPage(stay, today), /data-limit="4".*class="service-result" hidden>.*data-form="stays-pay-coupon"/);
  const giving = givingPage({ temple, open: true, funds: [], taken: [], simulator: true, sponsorshipKinds: [],
    rules: { minRupees: 1, maxRupees: 500, pledgeMaxInstalments: 10, policy: 'pilot' } }, today);
  assert.doesNotMatch(giving, /data-form="give"|data-form="pledge"/);
  assert.match(giving, /data-form="pledge-pay".*class="service-result" hidden>.*data-form="giving-pay"/);
});

test('service menus keep the temple scope, mark one destination and offer Kannada help navigation', async () => {
  const { serviceNav, queueDisplayPage } = await import('../src/devotee-public.ts');
  for (const page of ['tickets', 'stays', 'giving', 'amenity-booking', 'grievances'] as const) {
    const menu = serviceNav('lotus/test', page);
    assert.equal(menu.match(/aria-current="page"/g)?.length, 1);
    assert.equal(menu.match(/href="\/temples\/lotus%2Ftest\//g)?.length, 4);
    assert.ok(!menu.includes('/lotus%2Ftest/' + page));
  }
  assert.match(serviceNav('lotus', 'grievances', 'kn'), /ಸಹಾಯ ಮತ್ತು ದೂರುಗಳು/);
  const board = queueDisplayPage({ temple: { registryCode: 'lotus', name: 'Lotus' }, day: '2026-12-12', area: 'tickets',
    called: [{ number: 'G-001', desk: 'North & East', status: 'called' }, { number: 'A-002', desk: 'Desk B', status: 'called' }],
    waiting: { general: 1, assisted: 0, nextGeneral: 'G-003', nextAssisted: null }, priority: true });
  assert.match(board, /data-refresh="5".*data-now="G-001".*North &amp; East.*data-called="A-002".*G-003/s);
  assert.doesNotMatch(board, /data-called="G-001"|service-nav|<form/);
});
