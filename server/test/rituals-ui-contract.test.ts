// Baseline for the mytemple UI/UX work on Calendar and rituals (module 11, with Deity Home Booking): what each role can see and do on every ritual, calendar, setup,
// operations, deity-visit and Ministry ritual page, recorded from the application before any screen changes (test/fixtures/rituals-ui-contract.json).
// Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every assets or maintenance destination in the navigation.
// A redesigned screen must keep all of it: no form, field, rule or link may disappear and no role may gain one.
// Re-record only for an approved functional change: UPDATE_RITUALS_CONTRACT=1 node --test test/assets-ui-contract.test.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { ritualsContractWorld } from './rituals-contract-world.ts';
import type { Names } from './rituals-contract-world.ts';

const fixture = new URL('./fixtures/rituals-ui-contract.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(rit|rsr|dhd|dhb|req|src|blk|asg)-[\w-]{8,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(rituals|ritual-ops|deity-visits|hospitality\/rules|ministry\/rituals)\b/;
function formsOf(html: string, names: Names) {
  return [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(([f]) => {
    const open = /<form\b[^>]*>/.exec(f)![0];
    const fixed: Record<string, string> = {}, fields: Record<string, Record<string, unknown>> = {};
    for (const [tag] of f.matchAll(/<(?:input|textarea)\b[^>]*>/g)) {
      const name = attr(tag, 'name'), type = tag.startsWith('<textarea') ? 'textarea' : attr(tag, 'type') ?? 'text';
      if (!name) continue;
      if (type === 'hidden') { fixed[name] = name === 'requestKey' ? '{key}' : plain(attr(tag, 'value') ?? '', names); continue; }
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
const ourLink = /^\/(temple\/rituals|temple\/ritual-operations|temple\/deity-visits|ministry\/rituals)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();


export function ritualsPages(r: Awaited<ReturnType<typeof ritualsContractWorld>>['records'], temple: string) {
  const t = '/temple/rituals', d = '/temple/deity-visits', m = '/ministry/rituals';
  return ['/temple', t, t + '?from=2027-01-17', t + '/new', t + '/new?repeat=weekly', t + '/new?repeat=festival', t + '/blackouts', t + '/sources', t + '/qualifications', t + '/notifications', t + '/reconciliation',
    ...[r.open, r.given, r.cancelled].map(x => t + '/occurrences/' + x.id), t + '/series/' + r.series.id, '/temple/ritual-operations',
    d, d + '/book', d + '/deities', d + '/visits/' + r.visit.id, d + '/visits/' + r.visit.id + '/receipt',
    m, m + '/temples/' + temple, m + '/sources', m + '/rules?jurisdiction=syn-dist-1', m + '/rules/CR-1?jurisdiction=syn-dist-1',
    // Redesign pages (build 20 Dec 2026): the same forms, split over the menu's pages.
    t + '/calendar', t + '/festivals', t + '/priests'];
}

test('calendar and rituals: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const { h, names, sessions, records, temple } = await ritualsContractWorld();
  names.set(temple, '{temple a}');
  const pages = ritualsPages(records, temple);
  const roles: [string, string][] = [
    ['ritual lead', sessions.lead], ['ritual lead at the other temple', sessions.otherLead], ['priest (assigned)', sessions.priest], ['second priest', sessions.secondPriest], ['visiting priest', sessions.visitingPriest],
    ['executive officer', sessions.officer], ['rituals administrator', sessions.admin], ['appointed administrator', sessions.approver], ['grant approver', sessions.grantApprover],
    ['Ministry jurisdiction reviewer', sessions.ministry], ['Ministry reviewer of another district', sessions.ministryOther], ['state oversight reader', sessions.state],
    ['Ministry registry operator', sessions.registryOperator], ['Ministry registry approver', sessions.registryApprover], ['catalogue reviewer', sessions.catalogueReviewer],
  ];
  const seen: Record<string, Record<string, unknown>> = {};
  for (const [role, session] of roles) {
    const own: Record<string, unknown> = seen[role] = {};
    let nav: string[] | undefined;
    for (const url of pages) {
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
  if (process.env.UPDATE_RITUALS_CONTRACT === '1') { writeFileSync(fixture, text); return; }
  if (process.env.RITUALS_CONTRACT_OUT) { writeFileSync(process.env.RITUALS_CONTRACT_OUT, text); return; }
  const before = JSON.parse(readFileSync(fixture, 'utf8')), now = JSON.parse(text);
  const changed: string[] = [];
  for (const role of new Set([...Object.keys(before), ...Object.keys(now)])) for (const url of new Set([...Object.keys(before[role] ?? {}), ...Object.keys(now[role] ?? {})])) {
    try { assert.deepEqual(now[role]?.[url], before[role]?.[url]); } catch (e) { changed.push(`${role} · ${url}\n${String((e as Error).message).slice(0, 700)}`); }
  }
  assert.equal(changed.length, 0, `${changed.length} page(s) changed what a role can see or do:\n\n` + changed.slice(0, 8).join('\n\n'));
});
