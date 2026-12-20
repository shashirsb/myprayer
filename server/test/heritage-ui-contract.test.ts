// Baseline for the mytemple UI/UX work on Jewellery & Heritage (module 15): what each role can see and do on every heritage page, recorded from the
// application before any screen changes (test/fixtures/heritage-ui-contract.json), and the union of everything each role could do and open
// anywhere in the module (test/fixtures/heritage-ui-baseline.json, recorded once, never re-recorded for a redesign).
// Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every heritage destination in the navigation.
// A redesigned screen may move a form to another page, but no form, field, rule or link may disappear from the role, and no role may gain one:
// the second check compares the union per role with the baseline and fails on any difference.
// Re-record the per-page file only for a layout change: UPDATE_HERITAGE_CONTRACT=1 node --test test/heritage-ui-contract.test.ts
// Re-record the baseline only for a functional change that Shashi decided: UPDATE_HERITAGE_BASELINE=1 (list it as a decision).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { heritageContractWorld } from './heritage-contract-world.ts';
import type { Names } from './heritage-contract-world.ts';

const fixture = new URL('./fixtures/heritage-ui-contract.json', import.meta.url);
const baselineFile = new URL('./fixtures/heritage-ui-baseline.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(jhi|jis|jld|jcv|jin|imp|arc|jhe)-[\w-]{8,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(heritage|hundi\/valuables\/custody|hospitality\/(module|rules))\b/;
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
const ourLink = /^\/(temple\/heritage|ministry\/heritage)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();

// The module's only menu lines before the redesign (the temple's and the Ministry's); every other link counts as a link of the page.
const oldNavigation = ['/temple/heritage', '/ministry/heritage'];
type World = Awaited<ReturnType<typeof heritageContractWorld>>;
// The pages a role can open before the redesign (the original addresses stay valid after it) and the pages the redesign adds.
export function heritagePages(r: World['records'], temple: string) {
  const t = '/temple/heritage', one = (kind: string, ...recs: { id: string }[]) => recs.map(x => `${t}/${kind}/${x.id}`);
  return ['/temple', t, t + '/new', t + '/notifications', t + '/inspections/new', t + '/coverages/new', '/temple/heritage-records',
    ...one('items', r.awaiting, r.unvalued, r.lateItem, r.kiritam, r.necklace, r.requested, r.authorised, r.handed, r.out, r.offered, r.back, r.refused, r.cancelled, r.dented, r.damaged, r.missing),
    ...one('issues', r.lateIssue, r.iRequested, r.iAuthorised, r.iHanded, r.iOut, r.iOffered, r.iBack, r.iRefused, r.iCancelled),
    ...one('inspections', r.signed, r.returned, r.submitted), ...one('discrepancies', r.dWeight, r.dMissing), ...one('coverages', r.cBound, r.cApproved, r.cProposed),
    ...one('incidents', r.iDamage, r.iCrack, r.iLoss, r.iTheft),
    // Redesign pages: the same forms and links, split over short pages.
    t + '/register', t + '/work', t + '/valuation', t + '/rituals', t + '/inspections', t + '/insurance', t + '/incidents', t + '/history',
    '/ministry', '/ministry/heritage', '/ministry/heritage/temples/' + temple, '/ministry/heritage/rules?jurisdiction=syn-dist-1', '/ministry/heritage/rules/JH-1?jurisdiction=syn-dist-1'];
}
export const heritageRoles = (s: World['sessions']): [string, string][] => [
  ['heritage administrator (final decisions)', s.administrator], ['executive officer with final decisions', s.finalOfficer], ['executive officer (slot.configure)', s.officer],
  ['appointed administrator (authorises issues)', s.appointedAdministrator], ['appointed administrator who is also the officer', s.selfAdmin], ['asset custodian who records intake', s.clerk],
  ['asset custodian who holds the items', s.custodian], ['asset valuer', s.valuer], ['finance approver', s.finance], ['accountant', s.accountant], ['priest', s.priest], ['second priest', s.priest2],
  ['auditor', s.auditor], ['other temple custodian', s.otherClerk], ['other temple executive officer', s.otherOfficer],
  ['Ministry district reviewer', s.ministry1], ['Ministry other district reviewer', s.ministry2], ['Ministry state reader', s.state], ['Ministry proposer', s.operator], ['Ministry approver', s.regApprover], ['Ministry rule decider', s.ruleDecider],
];

test('heritage: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const world = await heritageContractWorld();
  const { h, names, sessions, records, temple } = world;
  names.set(temple, '{temple a}');
  const pages = heritagePages(records, temple);
  const seen: Record<string, Record<string, unknown>> = {}, union: Record<string, { forms: string[]; links: string[] }> = {};
  for (const [role, session] of heritageRoles(sessions)) {
    const own: Record<string, unknown> = seen[role] = {}, all = union[role] = { forms: [], links: [] } as { forms: string[]; links: string[] };
    const forms = new Set<string>(), links = new Set<string>();
    let nav: string[] | undefined;
    // Links count wherever they stand on the page (the page body or a drawer beside it), except the one menu line the module had before.
    for (const url of pages) {
      const r = await h.request(url, session);
      const key = plain(url, names);
      if (r.status !== 200) { own[key] = { status: r.status }; continue; }
      const body = /<main\b[\s\S]*<\/main>/.exec(r.text)?.[0] ?? r.text;
      nav ??= linksOf(r.text.replace(body, ''), names);
      const f = formsOf(r.text, names), l = linksOf(r.text, names).filter(x => !oldNavigation.includes(x));
      own[key] = { status: 200, forms: f, links: l };
      for (const x of f) forms.add(JSON.stringify(x));
      for (const x of l) links.add(x);
    }
    own.navigation = nav ?? [];
    all.forms = [...forms].sort(); all.links = [...links].sort();
  }
  const text = JSON.stringify(seen, null, 1) + '\n', baseline = JSON.stringify(union, null, 1) + '\n';
  if (process.env.UPDATE_HERITAGE_CONTRACT === '1') writeFileSync(fixture, text);
  if (process.env.UPDATE_HERITAGE_BASELINE === '1' || (process.env.UPDATE_HERITAGE_CONTRACT === '1' && !existsSync(baselineFile))) writeFileSync(baselineFile, baseline);
  if (process.env.UPDATE_HERITAGE_CONTRACT === '1' || process.env.UPDATE_HERITAGE_BASELINE === '1') return;
  if (process.env.HERITAGE_CONTRACT_OUT) { writeFileSync(process.env.HERITAGE_CONTRACT_OUT, text); writeFileSync(process.env.HERITAGE_CONTRACT_OUT + '.baseline', baseline); return; }
  // 1. Per role: everything it could do and open before the redesign, and nothing more (the original addresses are still visited above).
  const base = JSON.parse(readFileSync(baselineFile, 'utf8')), cur = JSON.parse(baseline);
  const lost: string[] = [];
  for (const role of Object.keys(base)) {
    const gone = (kind: 'forms' | 'links') => base[role][kind].filter((x: string) => !cur[role][kind].includes(x));
    const gained = (kind: 'forms' | 'links') => cur[role][kind].filter((x: string) => !base[role][kind].includes(x));
    for (const k of ['forms', 'links'] as const) {
      // Deliberate: a priest was shown links to the ornament page that answer 403 (a priest cannot read the register); they are plain text now.
      for (const x of gone(k)) if (!(k === 'links' && role === 'priest' && /^\/temple\/heritage\/items\//.test(x))) lost.push(`${role} lost a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
      // Deliberate (decision of the project owner, 2026-12-20): the executive officer asks for a ritual issue too, and it is authorised at once and marked.
      for (const x of gained(k)) if (!(k === 'forms' && role.startsWith('executive officer') && x.includes('"action":"/v1/heritage/issues"')) && !(k === 'links' && /^\/temple\/heritage\/(register|work|valuation|rituals|inspections|insurance|incidents|history)(\?|#|$)/.test(x))) lost.push(`${role} gained a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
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
