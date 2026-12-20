// Baseline for the mytemple UI/UX work on Assets and maintenance (module 8): what each role can see and do on every asset, repair, lifecycle,
// contractor-bill and Ministry assets page, recorded from the application before any screen changes (test/fixtures/assets-ui-contract.json).
// Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every assets or maintenance destination in the navigation.
// A redesigned screen must keep all of it: no form, field, rule or link may disappear and no role may gain one.
// Re-record only for an approved functional change: UPDATE_ASSETS_CONTRACT=1 node --test test/assets-ui-contract.test.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { assetsWorld } from './assets-world.ts';
import type { Names } from './assets-world.ts';

const fixture = new URL('./fixtures/assets-ui-contract.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(ast|ver|wo|val|dsp|trf|spm|pms|mb|rw|req)-[\w-]{8,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(assets|maintenance)\b/;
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
const ourLink = /^\/(temple\/assets|ministry\/assets|temple\/procurement\/maintenance|asset-tag)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();


export function assetsPages(r: Awaited<ReturnType<typeof assetsWorld>>['records'], temple: string) {
  const a = '/temple/assets', l = a + '/lifecycle';
  return ['/temple', a, a + '/new',
    ...[r.noCustodian, r.unverified, r.verified, r.discrepancy, r.closedAsset].map(x => a + '/items/' + x.id),
    ...[r.reported, r.assigned, r.repaired, r.closed].map(x => a + '/work-orders/' + x.id),
    l, l + '/assets/' + r.verified.id, l + '/assets/' + r.noCustodian.id, l + '/valuations/' + r.valuedOk.id, l + '/valuations/' + r.valuePending.id, l + '/disposals/' + r.disposal.id,
    l + '/transfers/' + r.move.id, l + '/transfers/' + r.transfer.id, l + '/spares/' + r.spare.id, l + '/tags/' + r.tag.id, l + '/scan',
    '/temple/procurement/maintenance', '/ministry/assets', '/ministry/assets/temples/' + temple,
    // Redesign pages (approved mockup 20 Dec 2026): the same forms, split over the menu's pages.
    a + '/register', a + '/register?show=check', a + '/repairs', a + '/report', a + '/report/' + r.verified.id, l + '/planned', l + '/tags', l + '/depreciation', a + '/bills', a + '/check', a + '/check?asset=' + r.unverified.id];
}

test('assets and maintenance: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const { h, names, sessions, records, temple } = await assetsWorld();
  names.set(temple, '{temple a}');
  const pages = assetsPages(records, temple);
  const roles: [string, string][] = [
    ['maintenance administrator', sessions.admin], ['executive officer', sessions.officer], ['executive officer with final decisions', sessions.finalOfficer],
    ['asset custodian (registrar)', sessions.custodian], ['second asset custodian (verifier)', sessions.verifier], ['asset valuer', sessions.valuer],
    ['maintenance supervisor (retired role)', sessions.supervisor], ['works contractor (assigned)', sessions.contractor], ['works contractor (not assigned)', sessions.otherContractor],
    ['works certifier', sessions.certifier], ['maintenance worker', sessions.worker], ['finance approver', sessions.finance], ['accountant', sessions.accountant],
    ['kitchen lead (reports faults)', sessions.reporter], ['auditor', sessions.auditor], ['cashier (no access)', sessions.cashier], ['gate verifier (no access)', sessions.gate],
    ['other temple asset custodian', sessions.otherCustodian],
    ['Ministry proposer', sessions.operator], ['Ministry approver', sessions.approver], ['Ministry finance', sessions.ministryFinance], ['Ministry jurisdiction reviewer', sessions.ministryReviewer],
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
  if (process.env.UPDATE_ASSETS_CONTRACT === '1') { writeFileSync(fixture, text); return; }
  if (process.env.ASSETS_CONTRACT_OUT) { writeFileSync(process.env.ASSETS_CONTRACT_OUT, text); return; }
  const before = JSON.parse(readFileSync(fixture, 'utf8')), now = JSON.parse(text);
  const changed: string[] = [];
  for (const role of new Set([...Object.keys(before), ...Object.keys(now)])) for (const url of new Set([...Object.keys(before[role] ?? {}), ...Object.keys(now[role] ?? {})])) {
    try { assert.deepEqual(now[role]?.[url], before[role]?.[url]); } catch (e) { changed.push(`${role} · ${url}\n${String((e as Error).message).slice(0, 700)}`); }
  }
  assert.equal(changed.length, 0, `${changed.length} page(s) changed what a role can see or do:\n\n` + changed.slice(0, 8).join('\n\n'));
});
