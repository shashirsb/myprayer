// Baseline for the mytemple UI/UX work on Temple institutions (module 19: hall bookings, books and media, classes, goshala, scholarships, partner hospitals and
// charities, public notices): what each role can see and do on every institutions page, recorded from the application before any screen changes
// (test/fixtures/institutions-ui-contract.json), and the union of everything each role could do and open anywhere in the module
// (test/fixtures/institutions-ui-baseline.json, recorded once, never re-recorded for a redesign).
// Layout, wording and styling are not recorded. What is recorded: whether the page opens for the role (status); every form (where it posts, its fixed
// values, each field with type, required, limits and choices); every link inside the whole page (drawers included) and every institutions destination in the navigation.
// A redesigned screen may move a form to another page, but no form, field, rule or link may disappear from the role, and no role may gain one.
// Re-record the per-page file only for a layout change: UPDATE_INSTITUTIONS_CONTRACT=1 node --test test/institutions-ui-contract.test.ts
// Re-record the baseline only for a functional change that Shashi decided: UPDATE_INSTITUTIONS_BASELINE=1 (list it as a decision).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { institutionsContractWorld } from './institutions-contract-world.ts';
import type { Names } from './institutions-contract-world.ts';

const fixture = new URL('./fixtures/institutions-ui-contract.json', import.meta.url);
const baselineFile = new URL('./fixtures/institutions-ui-baseline.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(hall|prg|pub|crs|enr|ani|spn|sch|app|aff|crd|med|in)-[\w-]{10,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(institutional|hospitality\/(module|rules))\b/;
function formsOf(html: string, names: Names) {
  return [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(([f]) => {
    const open = /<form\b[^>]*>/.exec(f)![0];
    const fixed: Record<string, string> = {}, fields: Record<string, Record<string, unknown>> = {};
    for (const [tag] of f.matchAll(/<(?:input|textarea)\b[^>]*>/g)) {
      const name = attr(tag, 'name'), type = tag.startsWith('<textarea') ? 'textarea' : attr(tag, 'type') ?? 'text';
      if (!name) continue;
      if (type === 'hidden') { fixed[name] = plain(attr(tag, 'value') ?? '', names); continue; }
      const field = fields[plain(name, names)] ??= { type, ...(has(tag, 'required') ? { required: true } : {}), ...Object.fromEntries(limits.filter(l => attr(tag, l) !== undefined).map(l => [l, plain(attr(tag, l)!, names)])) };
      if (type === 'radio' || type === 'checkbox') (field.choices ??= [] as string[], field.choices as string[]).push(plain(attr(tag, 'value') ?? 'on', names) + (has(tag, 'checked') ? ' (chosen)' : ''));
    }
    for (const [, tag, body] of f.matchAll(/(<select\b[^>]*>)([\s\S]*?)<\/select>/g)) {
      fields[plain(attr(tag, 'name')!, names)] = { type: 'select', ...(has(tag, 'required') ? { required: true } : {}), choices: [...body.matchAll(/<option\b[^>]*>/g)].map(([x]) => plain(attr(x, 'value') ?? '', names)) };
    }
    for (const [tag] of f.matchAll(/<button\b[^>]*>/g)) if (attr(tag, 'name')) (fields[plain(attr(tag, 'name')!, names)] ??= { type: 'button', choices: [] as string[] }).choices = [attr(tag, 'value')];
    return { action: plain(attr(open, 'action') ?? '', names), method: attr(open, 'method') ?? 'get', fixed, fields };
  }).filter(f => ours.test(f.action)).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
}
const ourLink = /^\/(temple\/institutions|ministry\/institutions|temples\/[^/]+\/institutions|temple\/notices\/institutions)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();

type World = Awaited<ReturnType<typeof institutionsContractWorld>>;
// The pages a role can open before the redesign (the original addresses stay valid after it).
export function institutionsPages(r: World['records'], temple: string) {
  const i = '/temple/institutions', at = (kind: string, ...docs: { id: string }[]) => docs.map(d => `${i}/${kind}/${d.id}`);
  return ['/temple', i, i + '/mantapa', i + '/new-hall', ...at('hall', r.hallActive, r.hallPrice, r.hallNew), i + '/new-programme', i + '/new-programme?hall=' + r.hallActive.id, ...at('programme', r.wedding, r.concert, r.past, r.called),
    i + '/publications', i + '/new-publication', ...at('publication', r.pubDraft, r.pubDone), i + '/education', i + '/new-course', ...at('course', r.courseOpen, r.courseDraft),
    i + '/goshala', i + '/new-animal', i + '/feed', i + '/sponsor', ...at('animal', r.animalWaiting, r.animalPlain), i + '/scholarships', i + '/new-scheme', ...at('scheme', r.schemeNew, r.schemeOpen), ...at('application', r.appReceived, r.appVerified, r.appAwarded),
    i + '/affiliates', i + '/new-affiliate', ...at('affiliate', r.affNew, r.affDone), i + '/cards', i + '/new-card?kind=programme&source=' + r.concert.id, i + '/new-card?kind=publication&source=' + r.pubDone.id, ...at('card', r.cardWaiting, r.cardLive),
    i + '/nope', i + '/hall/nope', '/temple/notices/institutions',
    '/ministry', '/ministry/institutions', '/ministry/institutions/temples/' + temple, '/ministry/institutions/rules?jurisdiction=syn-dist-1', '/ministry/institutions/rules/IN-1?jurisdiction=syn-dist-1'];
}
export const institutionsRoles = (s: World['sessions']): [string, string][] => [
  ['executive officer with final decisions', s.finalOfficer], ['module supervisor of the one-line temple', s.supervisorFinal], ['executive officer (slot.configure: prepares)', s.officer], ['approver (appointed administrator)', s.approver],
  ['module supervisor', s.supervisor], ['accountant', s.accountant], ['help desk operator', s.helpdesk], ['class teacher (priest)', s.teacher], ['second priest (not the class teacher)', s.teacher2], ['other temple executive officer', s.otherOfficer],
  ['Ministry district reviewer', s.ministry1], ['Ministry other district reviewer', s.ministry2], ['Ministry state reader', s.state], ['Ministry proposer', s.operator], ['Ministry approver', s.regApprover], ['Ministry rule decider', s.ruleDecider],
];

test('institutions: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const world = await institutionsContractWorld();
  const { h, names, sessions, records, temple, today, code } = world;
  names.set(temple, '{temple a}'); names.set(code, '{temple code}');
  const pages = institutionsPages(records, temple);
  const seen: Record<string, Record<string, unknown>> = {}, union: Record<string, { forms: string[]; links: string[] }> = {};
  for (const [role, session] of institutionsRoles(sessions)) {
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
  if (process.env.UPDATE_INSTITUTIONS_CONTRACT === '1') writeFileSync(fixture, text);
  if (process.env.UPDATE_INSTITUTIONS_BASELINE === '1' || (process.env.UPDATE_INSTITUTIONS_CONTRACT === '1' && !existsSync(baselineFile))) writeFileSync(baselineFile, baseline);
  if (process.env.UPDATE_INSTITUTIONS_CONTRACT === '1' || process.env.UPDATE_INSTITUTIONS_BASELINE === '1') return;
  if (process.env.INSTITUTIONS_CONTRACT_OUT) { writeFileSync(process.env.INSTITUTIONS_CONTRACT_OUT, text); writeFileSync(process.env.INSTITUTIONS_CONTRACT_OUT + '.baseline', baseline); return; }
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
const allowedNewLink = /^\/temple\/institutions#services$/;
