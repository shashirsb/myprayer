// Baseline for the mytemple UI/UX work on Festival Control (module 13): what each role can see and do on every festival page, recorded from the
// application before any screen changes (test/fixtures/festival-ui-contract.json), and the union of everything each role could do and open
// anywhere in the module (test/fixtures/festival-ui-baseline.json, recorded once, never re-recorded for a redesign).
// Layout, wording and styling are not recorded. What is recorded: whether the page opens for the role (status); every form (where it posts, its fixed
// values, each field with type, required, limits and choices); every link inside the page body and every festival destination in the navigation.
// A redesigned screen may move a form to another page, but no form, field, rule or link may disappear from the role, and no role may gain one.
// Re-record the per-page file only for a layout change: UPDATE_FESTIVAL_CONTRACT=1 node --test test/festival-ui-contract.test.ts
// Re-record the baseline only for a functional change that Shashi decided: UPDATE_FESTIVAL_BASELINE=1 (list it as a decision).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { festivalContractWorld } from './festival-contract-world.ts';
import type { Names } from './festival-contract-world.ts';

const fixture = new URL('./fixtures/festival-ui-contract.json', import.meta.url);
const baselineFile = new URL('./fixtures/festival-ui-baseline.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(fes|ntc|fpa|fpl|rev|inc|san|shf|cnt|fbc|fsl|fcc|qa|ffc|frf|fdp|fcn)-[\w-]{8,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(festival|hospitality\/(module|rules))\b/;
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
const ourLink = /^\/(temple\/festivals|temple\/festival-extensions|ministry\/festivals|ministry\/festival-extensions)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();

type World = Awaited<ReturnType<typeof festivalContractWorld>>;
// The pages a role can open before the redesign (the original addresses stay valid after it).
export function festivalPages(r: World['records'], temple: string) {
  const a = '/temple/festivals', at = (x: { id: string }, ...panels: string[]) => ['', ...panels].map(q => a + '/' + x.id + (q ? '/' + q : ''));
  const plan = ['zones', 'processions', 'gates', 'meals', 'counters', 'shuttles', 'routes', 'contacts'].map(s => 'plan?section=' + s);
  return ['/temple', a, a + '/new', a + '/notifications',
    ...at(r.draft, 'plan', ...plan, 'lifecycle'), ...at(r.pend, 'lifecycle', 'plan'), ...at(r.approved, 'lifecycle', 'shifts', 'notices', 'sanitation'),
    ...at(r.live, 'lifecycle', 'plan', 'shifts', 'shifts?shift=' + r.s1.id, 'shifts?shift=' + r.s2.id, 'crowd', 'incidents', 'incidents?incident=' + r.inc.id, 'notices', 'sanitation', 'departures', 'operations', 'review'),
    ...at(r.closed, 'lifecycle', 'plan', 'shifts', 'incidents', 'notices', 'review'), a + '/' + 'nope',
    '/temple/festival-extensions/' + r.live.id, '/temple/festival-extensions/' + r.closed.id,
    '/ministry', '/ministry/festivals', '/ministry/festivals/temples/' + temple, '/ministry/festivals/rules?jurisdiction=syn-dist-1', '/ministry/festivals/rules/FE-1?jurisdiction=syn-dist-1', '/ministry/festival-extensions'];
}
export const festivalRoles = (s: World['sessions']): [string, string][] => [
  ['festival administrator (final decisions)', s.administrator], ['executive officer with final decisions', s.finalOfficer], ['executive officer (slot.configure: plans)', s.officer],
  ['approver (policy approval)', s.approver], ['approver who is also the requester', s.self], ['control room (module supervisor)', s.control], ['crowd marshal', s.marshal], ['second crowd marshal', s.marshal2],
  ['volunteer', s.volunteer], ['second volunteer', s.volunteer2], ['other temple executive officer', s.otherOfficer],
  ['Ministry district reviewer', s.ministry1], ['Ministry other district reviewer', s.ministry2], ['Ministry state reader', s.state], ['Ministry proposer', s.operator], ['Ministry approver', s.regApprover], ['Ministry rule decider', s.ruleDecider],
];

test('festival: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const world = await festivalContractWorld();
  const { h, names, sessions, records, temple, today } = world;
  names.set(temple, '{temple a}');
  const pages = festivalPages(records, temple);
  const seen: Record<string, Record<string, unknown>> = {}, union: Record<string, { forms: string[]; links: string[] }> = {};
  for (const [role, session] of festivalRoles(sessions)) {
    const own: Record<string, unknown> = seen[role] = {}, all = union[role] = { forms: [], links: [] } as { forms: string[]; links: string[] };
    const forms = new Set<string>(), links = new Set<string>();
    let nav: string[] | undefined;
    for (const url of pages) {
      const r = await h.request(url, session);
      const key = plain(url, names).replace(today, '{today}');
      if (r.status !== 200) { own[key] = { status: r.status }; continue; }
      const body = /<main\b[\s\S]*<\/main>/.exec(r.text)?.[0] ?? r.text;
      nav ??= linksOf(r.text.replace(body, ''), names);
      const f = formsOf(r.text, names), l = linksOf(r.text, names); // the whole page: drawers sat outside <main>
      own[key] = { status: 200, forms: f, links: l };
      for (const x of f) forms.add(JSON.stringify(x));
      for (const x of l) links.add(x.replace(today, '{today}'));
    }
    own.navigation = nav ?? [];
    all.forms = [...forms].sort(); all.links = [...links].sort();
  }
  const text = JSON.stringify(seen, null, 1) + '\n', baseline = JSON.stringify(union, null, 1) + '\n';
  if (process.env.UPDATE_FESTIVAL_CONTRACT === '1') writeFileSync(fixture, text);
  if (process.env.UPDATE_FESTIVAL_BASELINE === '1' || (process.env.UPDATE_FESTIVAL_CONTRACT === '1' && !existsSync(baselineFile))) writeFileSync(baselineFile, baseline);
  if (process.env.UPDATE_FESTIVAL_CONTRACT === '1' || process.env.UPDATE_FESTIVAL_BASELINE === '1') return;
  if (process.env.FESTIVAL_CONTRACT_OUT) { writeFileSync(process.env.FESTIVAL_CONTRACT_OUT, text); writeFileSync(process.env.FESTIVAL_CONTRACT_OUT + '.baseline', baseline); return; }
  // 1. Per role: everything it could do and open before the redesign, and nothing more.
  const base = JSON.parse(readFileSync(baselineFile, 'utf8')), cur = JSON.parse(baseline);
  const lost: string[] = [];
  for (const role of Object.keys(base)) {
    for (const k of ['forms', 'links'] as const) {
      for (const x of base[role][k].filter((x: string) => !cur[role][k].includes(x))) lost.push(`${role} lost a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
      for (const x of cur[role][k].filter((x: string) => !base[role][k].includes(x))) if (!(k === 'links' && allowedNewLink.test(x))) lost.push(`${role} gained a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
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
// Links the redesign may add (new pages of the menu); none may remove one. Extended with each approved page.
const allowedNewLink = /^\/temple\/festivals\/(plans|alerts)(\?|$)/;
