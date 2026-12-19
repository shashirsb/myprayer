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
import { eticketWorld, type Names } from './eticket-world.ts';

const fixture = new URL('./fixtures/eticket-ui-contract.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'step', 'inputmode', 'accept'];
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
  const { h, names, code, roles } = await eticketWorld();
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
