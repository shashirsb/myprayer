// Baseline for the mytemple UI/UX work on Prasada and meals: what each role can see and do on every prasada and kitchen page, recorded from
// the application before any screen changes (test/fixtures/prasada-ui-contract.json). Layout, wording and styling are not recorded. What is
// recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every prasada or kitchen destination in the navigation.
// A redesigned screen must keep all of it: no form, field, rule or link may disappear and no role may gain one.
// Re-record only for an approved functional change: UPDATE_PRASADA_CONTRACT=1 node --test test/prasada-ui-contract.test.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { prasadaWorld } from './prasada-world.ts';
import type { Names } from './prasada-world.ts';

const fixture = new URL('./fixtures/prasada-ui-contract.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  return value.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(prs|srv|exp|slp|slip)-[\w-]{8,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /prasada|kitchen|hospitality\/rates|hospitality\/module|hospitality\/slips/;
function formsOf(html: string, names: Names) {
  return [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(([f]) => {
    const open = /<form\b[^>]*>/.exec(f)![0];
    const fixed: Record<string, string> = {}, fields: Record<string, Record<string, unknown>> = {};
    for (const [tag] of f.matchAll(/<(?:input|textarea)\b[^>]*>/g)) {
      const name = attr(tag, 'name'), type = tag.startsWith('<textarea') ? 'textarea' : attr(tag, 'type') ?? 'text';
      if (!name) continue;
      if (type === 'hidden') { fixed[name] = plain(attr(tag, 'value') ?? '', names); continue; }
      const field = fields[name] ??= { type, ...(has(tag, 'required') ? { required: true } : {}), ...Object.fromEntries(limits.filter(l => attr(tag, l) !== undefined).map(l => [l, plain(attr(tag, l)!, names)])) };
      if (type === 'radio' || type === 'checkbox') (field.choices ??= [] as string[], field.choices as string[]).push(plain(attr(tag, 'value') ?? 'on', names) + (has(tag, 'checked') ? ' (chosen)' : ''));
    }
    for (const [, tag, body] of f.matchAll(/(<select\b[^>]*>)([\s\S]*?)<\/select>/g)) {
      fields[attr(tag, 'name')!] = { type: 'select', ...(has(tag, 'required') ? { required: true } : {}), choices: [...body.matchAll(/<option\b[^>]*>/g)].map(([x]) => plain(attr(x, 'value') ?? '', names)) };
    }
    for (const [tag] of f.matchAll(/<button\b[^>]*>/g)) if (attr(tag, 'name')) (fields[attr(tag, 'name')!] ??= { type: 'button', choices: [] as string[] }).choices = [attr(tag, 'value')];
    return { action: plain(attr(open, 'action') ?? '', names), method: attr(open, 'method') ?? 'get', fixed, fields };
  }).filter(f => ours.test(f.action)).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
}
const ourLink = /^\/(temple|ministry|audit)\/(prasada|kitchen|hospitality)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();

export function prasadaPages(r: Awaited<ReturnType<typeof prasadaWorld>>['records'], day: (n: number) => string) {
  const p = '/temple/prasada', k = '/temple/kitchen';
  const issue = (slot: string, d: string) => p + '/issue?slot=' + slot + '&day=' + d;
  return [p, p + '?day=' + day(1), p + '/setup', p + '/times', issue(r.freeSlot.id, day(0)), issue(r.paidSlot.id, day(0)), issue(r.closedSlot.id, day(0)),
    ...[r.notServed, r.partly, r.served, r.couponPaid, r.cancelled, r.later].map(c => p + '/coupons/' + c.id),
    k, k + '?day=' + day(1), k + '/stock', k + '/plans/new?slot=' + r.paidSlot.id + '&day=' + day(0), k + '/plans/' + r.plan.id, k + '/plans/' + r.donePlan.id + '?day=' + day(0)];
}

test('prasada and meals: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const { h, names, sessions, records, day } = await prasadaWorld();
  const pages = prasadaPages(records, day);
  const ministryPages = ['/ministry/hospitality'];
  const roles: [string, string, string[]][] = [
    ['prasada administrator', sessions.admin, pages], ['executive officer', sessions.officer, pages], ['executive officer with final decisions', sessions.finalOfficer, pages],
    ['appointed administrator (price approver)', sessions.rateApprover, pages], ['kitchen lead', sessions.kitchen, pages], ['meal worker', sessions.server, pages],
    ['cashier', sessions.cashier, pages], ['accountant', sessions.accountant, pages], ['auditor', sessions.auditor, pages], ['gate verifier (no access)', sessions.gate, pages],
    ['other temple meal worker', sessions.otherServer, pages],
    ['Ministry proposer', sessions.operator, ministryPages], ['Ministry approver', sessions.approver, ministryPages], ['Ministry finance', sessions.ministryFinance, ministryPages],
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
  const text = JSON.stringify(seen, null, 1) + '\n';
  if (process.env.UPDATE_PRASADA_CONTRACT === '1') { writeFileSync(fixture, text); return; }
  const before = JSON.parse(readFileSync(fixture, 'utf8')), now = JSON.parse(text);
  const changed: string[] = [];
  for (const role of new Set([...Object.keys(before), ...Object.keys(now)])) for (const url of new Set([...Object.keys(before[role] ?? {}), ...Object.keys(now[role] ?? {})])) {
    try { assert.deepEqual(now[role]?.[url], before[role]?.[url]); } catch (e) { changed.push(`${role} · ${url}\n${String((e as Error).message).slice(0, 700)}`); }
  }
  assert.equal(changed.length, 0, `${changed.length} page(s) changed what a role can see or do:\n\n` + changed.slice(0, 8).join('\n\n'));
});
