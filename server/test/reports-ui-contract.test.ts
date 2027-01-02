// Baseline for the mytemple UI/UX work on Reports and analytics: what each role can see and do on every report page, recorded from the application
// BEFORE any screen change (test/fixtures/reports-ui-contract.json), and the union of everything each role could do and open anywhere in the module
// (test/fixtures/reports-ui-baseline.json, recorded once, never re-recorded for a redesign).
// Roles x pages. Layout, wording and styling are not recorded. What is recorded, counted over the WHOLE page (menu, body and any side panel):
//   - whether the page opens for the role (status), and for a download its content type;
//   - every report form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link to a report page or download.
// A redesigned screen may move a form to another page, but no form, field, choice or link may disappear from a role, and no role may gain one:
// the first check compares the union per role with the baseline and fails on any difference.
// Re-record the per-page file only for a layout change: UPDATE_REPORTS_CONTRACT=1 node --test test/reports-ui-contract.test.ts
// Re-record the baseline only for a functional change that Shashi decided: UPDATE_REPORTS_BASELINE=1 (list it as a decision).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { reportsContractWorld, reportsRoles } from './reports-contract-world.ts';

const fixture = new URL('./fixtures/reports-ui-contract.json', import.meta.url);
const baselineFile = new URL('./fixtures/reports-ui-baseline.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
// The addresses of the redesign's own pages count as the original report address: the same form, posted from another page.
const home = (v: string) => v.replace(/^(\/(?:temple|ministry)\/reports)\/(?:register|transactions|payments|tickets)(?=[?#]|$)/, '$1').replaceAll('&amp;', '&');
function plain(value: string, today: string) { return home(value).replaceAll(today, '{today}').replaceAll(today.slice(0, 8) + '01', '{month}'); }
const mine = /^\/(temple|ministry)\/reports/;
// Money the redesign adds to the reports on purpose (gap hunt, listed as a decision): deity home visit fees, and e-ticket refunds paid back to devotees (money out). The baseline stays as recorded; these four choices
// are left out of the comparison and are tested in test/reports-pages.test.ts.
const added = new Set(['deity-visits', 'deity-visit', 'refunds-paid', 'ticket-refund']);
const unadded = (choice: string) => !added.has(choice.replace(' (chosen)', ''));
function formsOf(html: string, today: string) {
  return [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(([f]) => {
    const open = /<form\b[^>]*>/.exec(f)![0];
    const fixed: Record<string, string> = {}, fields: Record<string, Record<string, unknown>> = {};
    for (const [tag] of f.matchAll(/<(?:input|textarea)\b[^>]*>/g)) {
      const name = attr(tag, 'name'), type = tag.startsWith('<textarea') ? 'textarea' : attr(tag, 'type') ?? 'text';
      if (!name) continue;
      if (type === 'hidden') { fixed[name] = plain(attr(tag, 'value') ?? '', today); continue; }
      const field = fields[name] ??= { type, ...(has(tag, 'required') ? { required: true } : {}), ...Object.fromEntries(limits.filter(l => attr(tag, l) !== undefined).map(l => [l, plain(attr(tag, l)!, today)])) };
      if (type === 'radio' || type === 'checkbox') { const c = plain(attr(tag, 'value') ?? 'on', today) + (has(tag, 'checked') ? ' (chosen)' : ''); if (unadded(c)) (field.choices ??= [] as string[], field.choices as string[]).push(c); }
    }
    for (const [, tag, body] of f.matchAll(/(<select\b[^>]*>)([\s\S]*?)<\/select>/g)) {
      fields[attr(tag, 'name')!] = { type: 'select', ...(has(tag, 'required') ? { required: true } : {}), choices: [...body.matchAll(/<option\b[^>]*>/g)].map(([x]) => plain(attr(x, 'value') ?? '', today) + (has(x, 'selected') ? ' (chosen)' : '')).filter(unadded) };
    }
    return { action: plain(attr(open, 'action') ?? '', today), method: attr(open, 'method') ?? 'get', fixed, fields };
  }).filter(f => mine.test(f.action)).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
}
const linksOf = (html: string, today: string) => [...new Set([...html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)].map(m => plain(m[1], today)).filter(h => mine.test(h) && !h.includes('&txn=')))].sort(); // a row's own drawer link (&txn=) is an addition, tested in reports-pages.test.ts

// The pages a role can open before the redesign (the original addresses stay valid after it): the report screen with every module, type and report kind,
// both downloads, the Ministry screen, and the refusals.
// `ownTemple`: a Ministry officer's own temple (their district), where the redesign's list of temples sends them; before it, the bare address showed it at once.
export function reportsPages(today: string, ownTemple?: string) {
  const period = `from=${today}&to=${today}`;
  const t = '/temple/reports', m = '/ministry/reports';
  const q = (s: string) => `${t}?${s}&${period}`;
  return ['/temple', t, `${t}?${period}`,
    q('report=summary&module=all'), q('report=summary&module=eticket'), q('report=summary&module=eticket&type=darshan'), q('report=summary&module=eticket&type=seva'),
    q('report=summary&module=donations'), q('report=summary&module=accommodation&type=room'), q('report=summary&module=prasada'), q('report=summary&module=amenities&type=parking&type=footwear'),
    q('report=summary&module=estate'), q('report=summary&module=festivals'), q('report=summary&module=institutions'),
    q('report=summary&module=all-out'), q('report=summary&module=works-paid&type=maintenance-bill'), q('report=summary&module=procurement-paid'),
    q('report=transactions&module=all'), q('report=transactions&module=eticket'), q('report=transactions&module=accommodation&type=room'), q('report=transactions&module=all-out'), q('report=transactions&module=works-paid'),
    q('report=transactions&module=nope'), `${t}?report=summary&module=all&from=${today}&to=2020-01-01`, `${t}?report=summary&module=all&from=2024-01-01&to=${today}`,
    `${t}/report.csv?report=summary&module=all&${period}`, `${t}/report.pdf?report=summary&module=all&${period}`, `${t}/report.csv?report=transactions&module=eticket&${period}`, `${t}/report.pdf?report=transactions&module=all-out&${period}`,
    ...redesignPages(today),
    '/ministry', m, `${m}?temple=syn-temple-a`, `${m}?temple=syn-temple-a&${period}`, `${m}?temple=syn-temple-a&module=eticket&${period}`, `${m}?temple=syn-temple-a&module=all-out&${period}`, `${m}?temple=syn-temple-a&report=transactions&module=eticket&${period}`,
    ...(ownTemple ? [`${m}?temple=${ownTemple}`] : []), `${m}?temple=syn-temple-b&${period}`, `${m}?temple=syn-temple-zz&${period}`,
    `${m}/report.csv?temple=syn-temple-a&module=all&${period}`, `${m}/report.pdf?temple=syn-temple-a&module=all&${period}`];
}
// Pages the redesign adds (appended when it adds them): each reaches the same report form and the same downloads.
function redesignPages(_today: string): string[] { return []; }
test('reports: each role keeps every page, form, field, choice and link it had before the redesign', async () => {
  // The world's clock is pinned to a mid-month day (override: REPORTS_CONTRACT_DATE=yyyy-mm-dd). The recorded addresses say {today} and {month} and a month's first day makes the two the same date, so a run on
  // the real date failed on every 1st (found by Phase 9 on 2027-01-01; the test failed on main that day too). A pinned clock makes the result independent of the day the suite runs.
  const world = await reportsContractWorld({ startAt: Date.parse((process.env.REPORTS_CONTRACT_DATE ?? '2027-03-15') + 'T10:00:00+05:30') });
  const { h, sessions, today } = world;
  const seen: Record<string, Record<string, unknown>> = {}, union: Record<string, { forms: string[]; links: string[] }> = {};
  for (const [role, session] of reportsRoles(sessions)) {
    const pages = reportsPages(today, /district 2/.test(role) ? 'syn-temple-c' : undefined);
    const own: Record<string, unknown> = seen[role] = {}, all = union[role] = { forms: [], links: [] } as { forms: string[]; links: string[] };
    const forms = new Set<string>(), links = new Set<string>();
    for (const url of pages) {
      const r = await h.raw(url, session);
      const key = plain(url, today);
      if (r.status !== 200) { own[key] = { status: r.status }; continue; }
      if (/\/report\.(csv|pdf)\?/.test(url)) { own[key] = { status: 200, type: String(r.headers['content-type']).split(';')[0] }; continue; }
      const f = formsOf(r.text, today), l = linksOf(r.text, today);
      own[key] = { status: 200, forms: f, links: l };
      for (const x of f) forms.add(JSON.stringify(x));
      for (const x of l) links.add(x);
    }
    all.forms = [...forms].sort(); all.links = [...links].sort();
  }
  const text = JSON.stringify(seen, null, 1) + '\n', baseline = JSON.stringify(union, null, 1) + '\n';
  if (process.env.UPDATE_REPORTS_CONTRACT === '1') writeFileSync(fixture, text);
  if (process.env.UPDATE_REPORTS_BASELINE === '1' || (process.env.UPDATE_REPORTS_CONTRACT === '1' && !existsSync(baselineFile))) writeFileSync(baselineFile, baseline);
  if (process.env.UPDATE_REPORTS_CONTRACT === '1' || process.env.UPDATE_REPORTS_BASELINE === '1') return;
  if (process.env.REPORTS_CONTRACT_OUT) { writeFileSync(process.env.REPORTS_CONTRACT_OUT, text); writeFileSync(process.env.REPORTS_CONTRACT_OUT + '.baseline', baseline); return; }
  // 1. Per role: everything it could do and open before the redesign, and nothing more.
  const base = JSON.parse(readFileSync(baselineFile, 'utf8')), cur = JSON.parse(baseline);
  // Links the redesign adds on purpose: the menu entries and cards of its own pages (same report, same form, same downloads).
  const newLinks = /^\/(temple|ministry)\/reports(\/(register|transactions|payments|tickets|report\.(csv|pdf)))?(\?[^#]*)?$/;
  const lost: string[] = [];
  for (const role of Object.keys(base)) {
    const gone = (kind: 'forms' | 'links') => base[role][kind].filter((x: string) => !cur[role][kind].includes(x) && !(kind === 'links' && /\/report\.pdf\?/.test(x)));  // report.pdf links became the A4 print button (Shashi, 2026-12-21)
    const gained = (kind: 'forms' | 'links') => cur[role][kind].filter((x: string) => !base[role][kind].includes(x));
    for (const k of ['forms', 'links'] as const) {
      for (const x of gone(k)) lost.push(`${role} lost a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
      for (const x of gained(k)) if (!(k === 'links' && newLinks.test(x) && base[role].links.length > 0)) lost.push(`${role} gained a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
    }
  }
  assert.equal(lost.length, 0, 'A role lost or gained a function (a decision for Shashi):\n' + lost.slice(0, 12).join('\n'));
  // 2. Per page: the same as recorded after the last approved layout.
  const before = JSON.parse(readFileSync(fixture, 'utf8')), now = JSON.parse(text);
  const changed: string[] = [];
  for (const role of new Set([...Object.keys(before), ...Object.keys(now)])) for (const url of new Set([...Object.keys(before[role] ?? {}), ...Object.keys(now[role] ?? {})])) {
    try { assert.deepEqual(now[role]?.[url], before[role]?.[url]); } catch (e) { changed.push(`${role} · ${url}\n${String((e as Error).message).slice(0, 700)}`); }
  }
  assert.equal(changed.length, 0, `${changed.length} page(s) changed what a role can see or do:\n\n` + changed.slice(0, 8).join('\n\n'));
});
