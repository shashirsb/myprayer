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
  assert.match(tickets, /report\.pdf\?report=summary&amp;module=eticket&amp;from=[\d-]+&amp;to=[\d-]+&amp;type=seva/, 'Seva has its own download');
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
