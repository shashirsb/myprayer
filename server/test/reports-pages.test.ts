// Reports and analytics pages after the redesign: "Reports today", the four short report pages, the menu group, the Ministry list of temples, the two money
// sources added by the gap hunt (deity home visits, e-ticket refunds paid back), and a crawl that follows every report link a role is shown.
// The report figures themselves are tested in test/reports.test.ts; what each role may open and do is in test/reports-ui-contract.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { reportsContractWorld, reportsRoles } from './reports-contract-world.ts';
import type { ReportsWorld } from './reports-contract-world.ts';

const world = (() => { let w: Promise<ReportsWorld> | undefined; return () => w ??= reportsContractWorld(); })();
const href = (html: string) => [...new Set([...html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&')))];

test('Reports today: the day in numbers, one button per report, per-module lines and downloads, for the roles that read reports', async () => {
  const w = await world(), { h, sessions, today } = w;
  for (const who of ['executiveOfficer', 'administrator', 'accountant', 'financeApprover'] as const) {
    const r = await h.raw('/temple/reports', sessions[who]);
    assert.equal(r.status, 200, who);
    assert.match(r.text, /<h1[^>]*>Reports today<\/h1>/, who);
    assert.match(r.text, /data-reports-today="\d+:\d+:\d+:\d+"/, who);
    for (const v of ['register', 'tickets', 'transactions', 'payments']) assert.ok(r.text.includes(`data-open-view="${v}"`), `${who}: button for ${v}`);
    assert.match(r.text, /data-pa="downloads"/);
  }
  const eo = (await h.raw('/temple/reports', sessions.executiveOfficer)).text;
  // 2 darshan receipts of 5 tickets, 150.00 in e-tickets; the seeded rooms, coupons, rent, hall and festival money; three bills paid.
  assert.match(eo, /data-today-module="eticket:2:15000"/);
  assert.match(eo, /data-today-module="accommodation:2:180000"/);
  assert.match(eo, /data-today-module="procurement-paid:1:116000"/);
  assert.match(eo, /data-today-module="works-paid:1:950000"/);
  assert.match(eo, /data-today-total="\d+:\d+:\d+:\d+"/);
  assert.match(eo, /Darshan tickets today[\s\S]*?<b>5<\/b>/, 'five darshan tickets today');
  assert.match(eo, new RegExp(`/temple/reports/report\\.pdf\\?report=summary&amp;module=all-out&amp;from=${today}&amp;to=${today}`));
  // The old address of the screen still runs its report; the bare address is the board.
  assert.match((await h.raw(`/temple/reports?report=summary&module=eticket&from=${today}&to=${today}`, sessions.executiveOfficer)).text, /data-summary-line="darshan:Morning Darshan:2:15000"/);
  assert.equal((await h.raw('/temple/reports', sessions.cashier)).status, 403);
  assert.equal((await h.raw('/temple/reports', sessions.ministryFinance)).status, 403, 'the temple board is for temple staff');
});

test('the menu has one Reports group for readers: today, register, seva and darshan, every transaction, money out; nobody else sees it', async () => {
  const w = await world(), { h, sessions } = w;
  const links = ['/temple/reports', '/temple/reports/register', '/temple/reports/tickets', '/temple/reports/transactions', '/temple/reports/payments'];
  for (const who of ['executiveOfficer', 'accountant', 'financeApprover', 'administrator'] as const) {
    const page = (await h.raw('/temple', sessions[who])).text;
    for (const l of links) assert.ok(href(page).includes(l), `${who} menu has ${l}`);
  }
  for (const who of ['cashier', 'supervisor', 'auditor'] as const) assert.ok(!href((await h.raw('/temple', sessions[who])).text).some(l => l.startsWith('/temple/reports')), `${who} has no reports menu`);
});

test('the four short pages run their own report by default and keep one form, and Seva and darshan are kept apart', async () => {
  const w = await world(), { h, sessions, today } = w;
  const eo = sessions.executiveOfficer;
  const reg = (await h.raw('/temple/reports/register', eo)).text;
  assert.match(reg, /<h1[^>]*>Collection register<\/h1>/);
  assert.match(reg, /data-summary-all="\d+"/, 'all money in, with the grand total');
  assert.match(reg, /data-first="/), assert.match(reg, /data-last="/);
  const tickets = (await h.raw(`/temple/reports/tickets?from=${today}&to=${today}`, eo)).text;
  assert.match(tickets, /<h1[^>]*>Seva and darshan tickets<\/h1>/);
  assert.ok(tickets.includes('data-ticket-type="seva"') && tickets.includes('data-ticket-type="darshan"'), 'one block per type');
  assert.match(tickets, /data-summary-line="darshan:Morning Darshan:2:15000"/);
  assert.match(tickets, /data-report-print="seva"[\s\S]*Seva print \(A4\)/, 'Seva has its own A4 print');
  assert.match(tickets, /report\.csv\?report=summary&amp;module=eticket&amp;from=[\d-]+&amp;to=[\d-]+&amp;type=seva/, 'Seva has its own CSV download');
  const list = (await h.raw(`/temple/reports/transactions?from=${today}&to=${today}`, eo)).text;
  assert.match(list, /<h1[^>]*>Every transaction<\/h1>/);
  assert.match(list, /data-transaction="[^"]+:completed"/);
  const out = (await h.raw(`/temple/reports/payments?from=${today}&to=${today}`, eo)).text;
  assert.match(out, /<h1[^>]*>Money out<\/h1>/);
  assert.match(out, /data-summary-all="\d+"/);
  assert.doesNotMatch(out, /data-summary-module="eticket/, 'collections are not in money out');
  // A page's own query overrides its default, and the form is the same on every page.
  const other = (await h.raw(`/temple/reports/register?report=transactions&module=eticket&from=${today}&to=${today}`, eo)).text;
  assert.match(other, /data-transaction=/);
  for (const html of [reg, tickets, list, out]) { assert.match(html, /data-report-form/); assert.match(html, /name="from"/); assert.match(html, /name="to"/); assert.match(html, /name="type"/); }
  // Same figures as the old address.
  assert.equal(/data-report-totals="([^"]+)"/.exec(tickets)?.[1], /data-report-totals="([^"]+)"/.exec((await h.raw(`/temple/reports?report=summary&module=eticket&from=${today}&to=${today}`, eo)).text)?.[1]);
});

test('Ministry: the bare address lists the temples in the area; each opens its summary; transactions stay with the temple', async () => {
  const w = await world(), { h, sessions } = w;
  const page = (await h.raw('/ministry/reports', sessions.ministryFinance)).text;
  assert.match(page, /data-ministry-report-temple="syn-temple-a"/);
  assert.match(page, /\/ministry\/reports\?temple=syn-temple-a/);
  assert.doesNotMatch(page, /data-report-form/, 'the form is on the temple page');
  const d2 = (await h.raw('/ministry/reports', sessions.ministryDistrict2)).text;
  assert.match(d2, /data-ministry-report-temple="syn-temple-c"/);
  assert.doesNotMatch(d2, /syn-temple-a/, 'a district reviewer sees only the temples of their district');
  const one = await h.raw('/ministry/reports?temple=syn-temple-a', sessions.ministryFinance);
  assert.equal(one.status, 200);
  assert.match(one.text, /data-report-form/); assert.match(one.text, /data-summary-module=/);
  assert.equal((await h.raw('/ministry/reports?temple=syn-temple-a', sessions.ministryDistrict2)).status, 403, 'another district');
  assert.doesNotMatch((await h.raw('/ministry/reports?temple=syn-temple-a&report=transactions&module=eticket', sessions.ministryFinance)).text, /data-transaction=/);
});

test('gap hunt: deity home visit fees are money in, e-ticket refunds paid back are money out, on the day they were paid', async () => {
  const w = await world(), { h, sessions, today, code } = w;
  const data = h.hospitalityStore.data as unknown as Record<string, Map<string, Record<string, unknown>>>;
  const at = h.clock().toISOString();
  const visit = (id: string, n: number, extra: Record<string, unknown>) => data.deityHomeVisits.set(id, { id, institution: 'syn-temple-a', number: code + '/DHV/00000' + n, deityName: 'Utsava murti', from: today, to: today, days: [today],
    amountMinor: 50000, status: 'paid', payment: { mode: 'cash', amountMinor: 50000, by: 'p1', at }, ...extra });
  visit('dv1', 1, {});
  visit('dv2', 2, { status: 'cancelled', cancel: { by: 'p1', role: 'x', at, reason: 'r', refund: { amountMinor: 20000, status: 'approved' } } });
  visit('dv3', 3, { status: 'booked', payment: undefined });
  const r = (await h.raw(`/temple/reports?report=summary&module=deity-visits&from=${today}&to=${today}`, sessions.executiveOfficer)).text;
  assert.match(r, /data-summary-line="deity-visit:Utsava murti:2:80000"/, 'two paid visits, the refund approved on one is taken off; the unpaid one is left out');
  assert.match(r, /Deity home visits/);
  await h.refundStore.transact(async tx => {
    await tx.insertLedger({ id: 'led-1', institution: 'syn-temple-a', kind: 'refund', amountMinor: 3000, currency: 'INR', orderId: 'o1', refundId: 'rf1', receiptNumber: code + '/R/000001', fulfilment: 'booked', counter: 'C1', cashier: 'p3', shift: 's', service: 'Morning Darshan', businessDay: today, at, source: 'refund:simulator' });
  });
  const out = (await h.raw(`/temple/reports?report=summary&module=all-out&from=${today}&to=${today}`, sessions.executiveOfficer)).text;
  assert.match(out, /data-summary-line="ticket-refund:Morning Darshan:1:3000"/);
  assert.match((await h.raw(`/temple/reports/payments?from=${today}&to=${today}`, sessions.executiveOfficer)).text, /E-ticket refunds paid/);
  const board = (await h.raw('/temple/reports', sessions.executiveOfficer)).text;
  assert.match(board, /data-today-module="refunds-paid:1:3000"/);
  assert.match(board, /data-today-module="deity-visits:2:80000"/);
  const csv = await h.raw(`/temple/reports/report.csv?report=transactions&module=refunds-paid&from=${today}&to=${today}`, sessions.executiveOfficer);
  assert.match(csv.text, /Total,,,,,1 transactions,,,1,30\.00,0\.00,30\.00/);
});

test('no dead links: every report link a role is shown opens (pages and downloads), from the board and each short page', async () => {
  const w = await world(), { h, sessions, today } = w;
  const roles = reportsRoles(sessions).filter(([name]) => !/cashier|supervisor|auditor/.test(name));
  for (const [role, session] of roles) {
    const ministry = /Ministry/.test(role);
    const start = ministry ? ['/ministry/reports'] : ['/temple/reports', '/temple/reports/register', '/temple/reports/tickets', '/temple/reports/transactions', '/temple/reports/payments'];
    const seen = new Set<string>();
    for (const url of start) {
      const page = await h.raw(url, session);
      assert.equal(page.status, 200, `${role} ${url}`);
      for (const l of href(page.text).filter(x => /^\/(temple|ministry)\/reports/.test(x))) {
        if (seen.has(l)) continue; seen.add(l);
        const r = await h.raw(l, session);
        assert.equal(r.status, 200, `${role}: ${url} links to ${l} (${r.status})`);
      }
    }
    assert.ok(seen.size >= (ministry ? 1 : 10), `${role} followed ${seen.size} links`);
  }
  void today;
});

test('Every transaction: each row opens its details in the right drawer; every type but seva and darshan has an A4 print; those two keep ticket printing', async () => {
  const w = await world(), { h, sessions, today } = w;
  const eo = sessions.executiveOfficer;
  const page = (await h.raw(`/temple/reports/transactions?from=${today}&to=${today}`, eo)).text;
  const rows = [...page.matchAll(/<tr data-transaction="([^"]+)" data-txn-row>(.*?)<\/tr>/gs)];
  assert.ok(rows.length >= 4, 'several rows');
  const links = [...page.matchAll(/<a data-opens-drawer data-txn-open href="([^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&'));
  assert.equal(links.length, rows.length, 'every row has its drawer link');
  assert.ok(links.every(l => l.startsWith('/temple/reports/transactions?') && l.includes('&txn=')), 'the link stays on this report and names the transaction');
  assert.doesNotMatch(page, /data-txn-drawer=/, 'no drawer until a row is opened');
  const seen = new Map<string, string>();
  for (const l of links) {
    const r = await h.raw(l, eo);
    assert.equal(r.status, 200, l);
    const type = decodeURIComponent(/txn=([^&]+)/.exec(l)![1]).split('|')[1];
    assert.match(r.text, /<aside data-drawer[^>]*data-size="wide"/, 'right drawer, wide');
    assert.match(r.text, /data-txn-drawer="[^"]+"/);
    for (const label of ['Date', 'Time', 'Module', 'Type', 'Net', 'Status', 'Temple']) assert.ok(r.text.includes(`<dt>${label}</dt>`), `${type} shows ${label}`);
    assert.match(r.text, /data-txn-source/, `${type} links to where it was recorded`);
    if (type === 'seva' || type === 'darshan') {
      assert.match(r.text, /data-txn-ticket-print/, `${type} keeps ticket printing`);
      assert.doesNotMatch(r.text, /data-txn-print\b|data-txn-sheet=/, `${type} has no A4 print`);
    } else {
      assert.match(r.text, /<button type="button" data-txn-print>Print \(A4\)<\/button>/, `${type} has Print (A4)`);
      assert.match(r.text, /data-txn-sheet="[^"]+"/);
      const format = /data-txn-format="(rc-receipt|rc-record)"/.exec(r.text)?.[1];
      assert.equal(format, ['rent', 'hundi'].includes(type) ? 'rc-record' : 'rc-receipt', type);
      if (type === 'room') assert.match(r.text, /class="rc-barcode"[\s\S]*ವಸತಿ ರಸೀದಿ - Room Booking Receipt[\s\S]*RUPEES ONLY[\s\S]*ಕಾರ್ಯ ನಿರ್ವಾಹಕ ಅಧಿಕಾರಿಗಳ ಪರವಾಗಿ/, 'devotee receipt format');
      if (type === 'room') assert.doesNotMatch(r.text, /ಕಾಣಿಕೆ ರಸೀದಿ/, 'a room receipt is not a donation (kanike) receipt');
      if (type === 'rent' || type === 'hundi') assert.match(r.text, /class="txn-sheet rc-sheet rc-record"[\s\S]*ಕಾರ್ಯ ನಿರ್ವಾಹಕ ಅಧಿಕಾರಿಗಳ ಪರವಾಗಿ/, 'administrative format');
      if (type === 'hundi') assert.match(r.text, /ಹುಂಡಿ ಪರ್ಖಾವಣೆ ನಡವಳಿ[\s\S]*ನೋಟುಗಳು[\s\S]*ನಾಣ್ಯಗಳು[\s\S]*Rs\. 500 x/, 'hundi count sheet');
    }
    seen.set(type, l);
  }
  assert.ok(seen.has('darshan') && seen.has('room') && seen.has('rent'), `types seen: ${[...seen.keys()].join(', ')}`);
  // A name that is no transaction opens the list only; the same permission as the list applies (reports readers only).
  assert.doesNotMatch((await h.raw(`/temple/reports/transactions?from=${today}&to=${today}&txn=nothing%7Cnone%7C0`, eo)).text, /data-txn-drawer=/);
  assert.equal((await h.raw(links[0], sessions.cashier)).status, 403);
  assert.doesNotMatch((await h.raw('/ministry/reports?temple=syn-temple-a&report=transactions&module=eticket&txn=eticket%7Cdarshan%7C1', sessions.ministryFinance)).text, /data-txn-drawer=|data-txn-open/);
});

test('the transaction drawer and its A4 sheet: A4 page, row click and print scripts, and only black, white, red and yellow', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../assets/staff/mytemple.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('/* Every transaction: the row opens'));
  assert.match(block, /@page txn\{size:A4 portrait/);
  assert.match(block, /page:txn/);
  const hues = [...block.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)].map(m => { const x = m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1]; return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16)); });
  assert.ok(hues.length > 10);
  for (const [r, g, b] of hues) assert.ok(!(g > r + 15 && g > b) && !(b > r + 15 && b > g), `no green or blue: ${[r, g, b]}`);
  const js = await readFile(new URL('../assets/staff/reports.js', import.meta.url), 'utf8');
  assert.match(js, /tr\[data-txn-row\]/);
  assert.match(js, /window\.print\(\)/);
});

test('amount in words follows the department wording, and the bar code carries the receipt number', async () => {
  const { rupeesInWords, barcode } = await import('../src/reports-sheet.ts');
  assert.equal(rupeesInWords(10100), 'ONE HUNDRED ONE RUPEES ONLY');
  assert.equal(rupeesInWords(679939000), 'SIXTY SEVEN LAKH NINETY NINE THOUSAND THREE HUNDRED NINETY RUPEES ONLY');
  assert.equal(rupeesInWords(12050), 'ONE HUNDRED TWENTY RUPEES AND FIFTY PAISE ONLY');
  assert.match(barcode('KMO2612/03'), /aria-label="Bar code of KMO2612\/03"/);
});

test('temple logo: the Executive Officer uploads it on the Modules page; it shows on the receipt sheet; nobody else can change it', async () => {
  const w = await world(), { h, sessions, today } = w;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('synthetic-logo-bytes')]);
  const eo = sessions.executiveOfficer;
  const page = (await h.raw('/temple/modules', eo)).text;
  assert.match(page, /data-logo-upload/);
  assert.match(page, /data-temple-logo="none"/);
  assert.match(page, /\/staff\/media-upload\.js/);
  assert.equal((await h.raw('/temple/logo', eo)).headers['content-type'], 'image/png', 'the mytemple logo until one is uploaded');
  assert.equal((await h.raw('/v1/temple-identity/logo', sessions.cashier, png, 'image/png')).status, 403);
  assert.equal((await h.raw('/v1/temple-identity/logo', sessions.accountant, png, 'image/png')).status, 403);
  assert.equal((await h.raw('/v1/temple-identity/logo', eo, Buffer.from('not a picture'), 'image/png')).status, 415);
  assert.equal((await h.raw('/v1/temple-identity/logo', eo, png, 'image/jpeg')).status, 415, 'the type must match the file');
  assert.equal((await h.raw('/v1/temple-identity/logo', eo, Buffer.concat([png, Buffer.alloc(1024 * 1024)]), 'image/png')).status, 400, 'over 1 MB');
  const up = await h.raw('/v1/temple-identity/logo', eo, png, 'image/png');
  assert.equal(up.status, 201, up.text);
  assert.equal((await h.raw('/v1/temple-identity/logo', eo, png, 'image/png')).status, 200, 'same file again changes nothing');
  const got = await h.raw('/temple/logo', sessions.accountant);
  assert.equal(got.status, 200);
  assert.ok(got.body.equals(png), 'the stored logo is served to the temple\'s own staff');
  assert.match((await h.raw('/temple/modules', eo)).text, /data-temple-logo="1"/);
  const sheetPage = (await h.raw(`/temple/reports/transactions?from=${today}&to=${today}`, eo)).text;
  const link = /href="([^"]+&amp;txn=accommodation[^"]+)"/.exec(sheetPage)![1].replaceAll('&amp;', '&');
  const drawer = (await h.raw(link, eo)).text;
  assert.match(drawer, /<img class="rc-logo" src="\/temple\/logo"/);
  assert.match(drawer, /src="\/staff\/art\/karnataka-emblem"/);
});


test('the A4 receipt title follows the transaction type, and only donations say kanike', async () => {
  const { receiptTitle } = await import('../src/reports-sheet.ts');
  const r = (type: string, typeLabel = 'X') => receiptTitle({ type, typeLabel } as never);
  assert.match(r('donation'), /^ಕಾಣಿಕೆ ರಸೀದಿ - Donation Receipt$/);
  for (const [type, en] of [['room', 'Room Booking'], ['caution', 'Caution Deposit'], ['meal', 'Meal Coupon'], ['prasada', 'Prasada'], ['footwear', 'Footwear Stand'], ['baggage', 'Cloak Room'], ['phone', 'Mobile Phone Deposit'],
    ['bathing', 'Bathing'], ['rest', 'Rest Hall'], ['parking', 'Parking'], ['tonsure', 'Tonsure'], ['vehicle', 'Vehicle Service'], ['festival-sale', 'Festival Counter'], ['hall', 'Hall'], ['goshala', 'Goshala Sponsorship'], ['deity-visit', 'Deity Home Visit']]) {
    assert.ok(r(type).endsWith(`${en.includes('Hall') && type === 'hall' ? 'Hall (Mantapa)' : en} Receipt`), type);
    assert.doesNotMatch(r(type), /ಕಾಣಿಕೆ/, type);
  }
  assert.equal(r('something-new', 'New thing'), 'ರಸೀದಿ - New thing Receipt');
});
