// Baseline for the mytemple UI/UX work on E-tickets: what each role can see and do on every e-ticket page, recorded from the application
// before any screen changes (test/fixtures/eticket-ui-contract.json). Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every e-ticket form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every e-ticket link inside the page body, and every e-ticket destination in the navigation.
// A redesigned screen must keep all of it: no form, field, rule or link may disappear and no role may gain one.
// Re-record only for an approved functional change: UPDATE_ETICKET_CONTRACT=1 node --test test/eticket-ui-contract.test.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { demoApprover, demoCatalogueReviewer, demoFinanceApprover, demoLogin, demoModuleAdmin, demoRegistryApprover, demoRegistryOperator, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';

const fixture = new URL('./fixtures/eticket-ui-contract.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'step', 'inputmode', 'accept'];
type Names = Map<string, string>;
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  return value.replace(uuid, id => names.get(id) ?? '{id}').replace(/\bcounter-[0-9a-f]{8}\b/g, m => names.get(m) ?? '{counter}')
    .replace(/\b\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?\b/g, '{day}').replace(/\b\d{2}:\d{2}\b/g, '{time}').replaceAll('&amp;', '&');
}
const ticketAction = /ticketing|counters|slots|catalogue|refunds|refund-approvals|admission|gate-devices|devices|registry\/changes|modules\/requests|closures|waitlist|reprints|tills|upi|payments|print-agent|policies|public\/temples/;
function formsOf(html: string, names: Names) {
  return [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(([f]) => {
    const open = /<form\b[^>]*>/.exec(f)![0];
    const fixed: Record<string, string> = {}, fields: Record<string, Record<string, unknown>> = {};
    for (const [tag] of f.matchAll(/<(?:input|textarea)\b[^>]*>/g)) {
      const name = attr(tag, 'name'), type = tag.startsWith('<textarea') ? 'textarea' : attr(tag, 'type') ?? 'text';
      if (!name) continue;
      // Request keys are fresh on every render; only their presence matters.
      if (type === 'hidden') { fixed[name] = /key$/i.test(name) ? '{key}' : plain(attr(tag, 'value') ?? '', names); continue; }
      const field = fields[name] ??= { type, ...(has(tag, 'required') ? { required: true } : {}), ...Object.fromEntries(limits.filter(l => attr(tag, l) !== undefined).map(l => [l, plain(attr(tag, l)!, names)])) };
      if (type === 'radio' || type === 'checkbox') (field.choices ??= [] as string[], field.choices as string[]).push(plain(attr(tag, 'value') ?? 'on', names) + (has(tag, 'checked') ? ' (chosen)' : ''));
    }
    for (const [, tag, body] of f.matchAll(/(<select\b[^>]*>)([\s\S]*?)<\/select>/g)) {
      fields[attr(tag, 'name')!] = { type: 'select', ...(has(tag, 'required') ? { required: true } : {}), choices: [...body.matchAll(/<option\b[^>]*>/g)].map(([x]) => plain(attr(x, 'value') ?? '', names)) };
    }
    for (const [tag] of f.matchAll(/<button\b[^>]*>/g)) if (attr(tag, 'name')) (fields[attr(tag, 'name')!] ??= { type: 'button', choices: [] as string[] }).choices = [attr(tag, 'value')];
    return { action: plain(attr(open, 'action') ?? '', names), method: attr(open, 'method') ?? 'get', fixed, fields };
  }).filter(f => ticketAction.test(f.action)).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
}
const ticketLink = /^\/(temple|ministry)\/(catalogue|slots|settings|policies|counters|devices|counter|reprints|gate|refunds|finance|devotee\/(tickets|waitlist|closures|revisions|queue))|^\/temples\/[^/]+\/tickets/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ticketLink.test(h)))].sort();

test('e-tickets: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const w = await bookingWorld({ capacity: 60, gate: true });
  const { h } = w;
  const names: Names = new Map();
  const ok = async (p: Promise<{ status: number; text: string; json: () => Record<string, any> }>, status?: number) => {
    const r = await p; assert.ok(status ? r.status === status : r.status < 300, r.status + ' ' + r.text); return r.json();
  };
  let k = 0;
  const rk = () => 'ec-' + String(++k).padStart(6, '0') + '-key';
  const minute = () => h.advance(61_000);
  minute();
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const admin = await h.signIn(demoModuleAdmin, 'ticketing-administrator@temple-a');
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  minute();
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-02');
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const auditor = await h.signIn(demoLogin, 'auditor@temple-a');
  minute();
  const hundi = await h.signIn(demoLogin, 'hundi-counter@temple-a');
  minute();

  // ---- One record in every state a screen can show. ----
  names.set(w.item.a, '{item approved}'); names.set(w.slot.a, '{slot today}');
  const draft = (await ok(h.request('/v1/ticketing/items', w.officer.a, { name: 'Tade seva', kind: 'seva' }))).item.id; names.set(draft, '{item no price}');
  const priced = (await ok(h.request('/v1/ticketing/items', w.officer.a, { name: 'Vahana seva', kind: 'seva' }))).item.id; names.set(priced, '{item price asked}');
  const asked = await ok(h.request('/v1/ticketing/tariffs', w.officer.a, { item: priced, amount: '500', effectiveOn: w.day(0), reason: 'Synthetic rate' }), 201);
  names.set(asked.tariff.id, '{tariff asked}');
  const submitted = (await ok(h.request('/v1/ticketing/items', w.officer.a, { name: 'Special darshan', kind: 'darshan' }))).item.id; names.set(submitted, '{item with the Ministry}');
  await w.price('a', submitted, '100');
  await ok(h.request('/v1/catalogue/offerings/submit', w.officer.a, { item: submitted, reason: 'Synthetic submission' }));
  const later = await w.slotFor('a', 10, '06:30'); names.set(later, '{slot later}');
  const hold = await w.hold('a', 1); names.set(hold.id, '{hold open}');
  const paidHold = await w.hold('a', 2); names.set(paidHold.id, '{hold paid}');
  const order = await w.order('a', paidHold.id); names.set(order.id, '{order paid}');
  assert.equal((await w.capture('a', order)).json().outcome, 'booked');
  const receipt = [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!; names.set(receipt.id, '{receipt}');
  assert.equal((await h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
  await ok(h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: 2, requestKey: rk(), printer: 'syn-printer-01' }), 201);
  const tickets = [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receipt.id).sort((a, b) => a.index - b.index);
  tickets.forEach((t, i) => names.set(t.id, '{ticket ' + (i + 1) + '}'));
  const reprint = (await ok(h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: tickets[0].id, reason: 'Ticket torn at the gate queue' }))).request;
  names.set(reprint.id, '{reprint asked}');
  const refundHold = await w.hold('a', 1), refundOrder = await w.order('a', refundHold.id);
  names.set(refundHold.id, '{hold refunded}'); names.set(refundOrder.id, '{order refund asked}');
  assert.equal((await w.capture('a', refundOrder)).json().outcome, 'booked');
  const refund = (await ok(h.request('/v1/refunds/request', w.cashier.a, { order: refundOrder.id, reason: 'Devotee cannot stay' }))).refund;
  names.set(refund.id, '{refund asked}');
  const closure = (await ok(h.request('/v1/ticketing/closures/propose', w.officer.a, { from: w.day(3), to: w.day(3), cause: 'weather', reason: 'Heavy rain, flooding near the temple', publicMessage: 'Closed because of flooding', requestKey: rk() }), 201)).closure;
  names.set(closure.id, '{closure asked}');
  const counter = (await ok(h.request('/v1/counters/create', admin, { name: 'Counter North', person: demoSecondCounter }), 201));
  names.set(counter.counter.id, '{counter north}');
  minute();
  const moved = await h.signIn(demoSecondCounter, counter.assignment.assignmentId);
  for (const r of h.bookingStore.receiptsById.values()) if (!names.has(r.id)) names.set(r.id, '{receipt other}');
  for (const o of h.bookingStore.ordersById?.values?.() ?? []) if (!names.has(o.id)) names.set(o.id, '{order other}');

  // ---- Every page, for every role. ----
  const code = w.code('a');
  const pages = ['/temple', '/temple/modules', '/temple/catalogue', '/temple/catalogue/new', '/temple/catalogue/statewide',
    ...[w.item.a, draft, priced, submitted].map(i => '/temple/catalogue/items/' + i), '/temple/catalogue/items/' + w.item.a + '/slots',
    '/temple/slots/' + w.slot.a, '/temple/slots/' + later, '/temple/settings', '/temple/policies', '/temple/counters', '/temple/devices', '/temple/counter/tickets',
    '/temple/counter/tills', '/temple/counter', '/temple/counter/work', '/temple/counter/holds/' + hold.id, '/temple/counter/holds/' + paidHold.id,
    '/temple/reprints', '/temple/gate', '/temple/gate/exceptions', '/temple/refunds', '/temple/finance',
    '/temple/devotee/tickets', '/temple/devotee/waitlist', '/temple/devotee/closures', '/temple/devotee/revisions', '/temple/devotee/queue'];
  const ministryPages = ['/ministry', '/ministry/catalogue', '/ministry/catalogue/offerings/' + submitted, '/ministry/modules', '/ministry/registry'];
  const roles: [string, string, string[]][] = [
    ['executive officer', w.officer.a, pages], ['appointed administrator', w.admin.a, pages], ['e-ticket administrator', admin, pages],
    ['ticketing supervisor (old role)', supervisor, pages], ['cashier', w.cashier.a, pages], ['second cashier, new counter', moved, pages],
    ['gate verifier', gate, pages], ['finance approver', finance, pages], ['auditor', auditor, pages], ['hundi counter (no e-tickets)', hundi, pages],
    ['other temple cashier', w.cashier.b, pages],
    ['Ministry catalogue reviewer', w.reviewer, ministryPages], ['Ministry registry operator', operator, ministryPages], ['Ministry approver (DC)', approver, ministryPages],
  ];
  const seen: Record<string, Record<string, unknown>> = {};
  for (const [role, session, list] of roles) {
    const own: Record<string, unknown> = seen[role] = {};
    let nav: string[] | undefined;
    for (const url of list) {
      const r = await h.request(url, session);
      const key = plain(url, names);
      if (r.status !== 200) { own[key] = { status: r.status }; continue; }
      const body = /<main\b[\s\S]*<\/main>/.exec(r.text)?.[0] ?? r.text;
      nav ??= linksOf(r.text.replace(body, ''), names);
      own[key] = { status: 200, forms: formsOf(r.text, names), links: linksOf(body, names) };
    }
    own.navigation = nav ?? [];
  }
  // The public online booking page, with no session.
  const publicPage = await h.request('/temples/' + encodeURIComponent(code) + '/tickets', '');
  seen.public = { '/temples/{code}/tickets': publicPage.status === 200 ? { status: 200, forms: formsOf(publicPage.text, names), links: linksOf(publicPage.text, names).map(l => l.replace(encodeURIComponent(code), '{code}')) } : { status: publicPage.status } };
  const text = JSON.stringify(seen, null, 1).replaceAll(encodeURIComponent(code), '{code}').replaceAll(code, '{code}') + '\n';
  if (process.env.UPDATE_ETICKET_CONTRACT === '1') { writeFileSync(fixture, text); return; }
  const before = JSON.parse(readFileSync(fixture, 'utf8')), now = JSON.parse(text);
  const changed: string[] = [];
  for (const role of new Set([...Object.keys(before), ...Object.keys(now)])) for (const url of new Set([...Object.keys(before[role] ?? {}), ...Object.keys(now[role] ?? {})])) {
    try { assert.deepEqual(now[role]?.[url], before[role]?.[url]); } catch (e) { changed.push(`${role} · ${url}\n${String((e as Error).message).slice(0, 700)}`); }
  }
  assert.equal(changed.length, 0, `${changed.length} page(s) changed what a role can see or do:\n\n` + changed.slice(0, 8).join('\n\n'));
});
