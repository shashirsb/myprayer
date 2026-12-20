// Baseline for the mytemple UI/UX work on Cleanliness and sanitation (module 12): what each role can see and do on every sanitation page, recorded from the
// application before any screen changes (test/fixtures/sanitation-ui-contract.json), and the union of everything each role could do and open
// anywhere in the module (test/fixtures/sanitation-ui-baseline.json, recorded once, never re-recorded for a redesign).
// Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every sanitation destination in the navigation.
// A redesigned screen may move a form to another page, but no form, field, rule or link may disappear from the role, and no role may gain one:
// the second check compares the union per role with the baseline and fails on any difference.
// Re-record the per-page file only for a layout change: UPDATE_SANITATION_CONTRACT=1 node --test test/sanitation-ui-contract.test.ts
// Re-record the baseline only for a functional change that Shashi decided: UPDATE_SANITATION_BASELINE=1 (list it as a decision).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { sanitationContractWorld } from './sanitation-contract-world.ts';
import type { Names } from './sanitation-contract-world.ts';

const fixture = new URL('./fixtures/sanitation-ui-contract.json', import.meta.url);
const baselineFile = new URL('./fixtures/sanitation-ui-baseline.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(area|chk|sch|sub|ins|rei|reo|inv|ctr|rcv|iss|adj|itm|con|ret|sen|ast|mr)-[\w-]{8,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(sanitation|hospitality\/(module|rules))\b/;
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
      fields[attr(tag, 'name')!] = { type: 'select', ...(has(tag, 'required') ? { required: true } : {}), choices: [...body.matchAll(/<option\b[^>]*>/g)].map(([x]) => plain(attr(x, 'value') ?? '', names)).filter(v => !/@draft-/.test(v)) };  // the test world's own drafting seats are not part of the role contract
    }
    for (const [tag] of f.matchAll(/<button\b[^>]*>/g)) if (attr(tag, 'name')) (fields[attr(tag, 'name')!] ??= { type: 'button', choices: [] as string[] }).choices = [attr(tag, 'value')];
    return { action: plain(attr(open, 'action') ?? '', names), method: attr(open, 'method') ?? 'get', fixed, fields };
  }).filter(f => ours.test(f.action)).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
}
const ourLink = /^\/(temple\/sanitation|ministry\/sanitation)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();

type World = Awaited<ReturnType<typeof sanitationContractWorld>>;
// The pages a role can open before the redesign (the original addresses stay valid after it), then the pages of the redesign.
export function sanitationPages(r: World['records'], temple: string) {
  const s = '/temple/sanitation', m = '/ministry/sanitation';
  return ['/temple', s, s + '/areas/new', ...[r.toiletArea, r.block, r.water, r.old].map(a => s + '/areas/' + a.id),
    s + '/checklists', ...[r.toilet, r.waiting, r.rejected, r.rooms].map(c => s + '/checklists/' + c.id),
    s + '/schedule', s + '/schedule?area=' + r.toiletArea.id,
    ...[r.rSub, r.rFix, r.rDone, r.rClosed, r.rRepair, r.rLate, r.rLater, r.rFree, r.rCancel, r.rReopen, r.rOther].map(x => s + '/rounds/' + x.id),
    ...[r.fixCritical, r.fixMinor, r.fixDone, r.fixRepair].map(x => s + '/actions/' + x.id), s + '/notifications', s + '/report',
    s + '/contracts', ...[r.contract, r.draftedContract].map(x => s + '/contracts/' + x.id), ...[r.inv1, r.inv2, r.inv3, r.inv4].map(x => s + '/invoices/' + x.id), s + '/stock', s + '/stock/' + r.phenyl.id, s + '/stock/' + r.brooms.id,
    s + '/sensors', s + '/sensors/' + r.s1.id, s + '/sensors/' + r.s2.id, '/temple/sanitation-locations',
    // Redesign pages: the same forms and links, split over short pages.
    s + '/areas', s + '/rounds', s + '/actions', s + '/decisions',
    '/ministry', m, m + '/temples/' + temple, m + '/rules?jurisdiction=syn-dist-1', m + '/rules/SN-1?jurisdiction=syn-dist-1', m + '/rules/SN-2?jurisdiction=syn-dist-1', m + '/rules/SN-3?jurisdiction=syn-dist-1', '/ministry/sanitation-locations', '/ministry/sanitation-locations/' + temple];
}
export const sanitationRoles = (s: World['sessions']): [string, string][] => [
  ['sanitation administrator', s.administrator], ['executive officer with final decisions', s.finalOfficer], ['executive officer (slot.configure)', s.officer],
  ['approver (policy approval)', s.approver], ['approver who is also the drafter', s.self], ['sanitation supervisor (schedules)', s.supervisor], ['second supervisor (inspects)', s.inspector],
  ['accommodation supervisor (inspects)', s.accSupervisor], ['cleaner', s.cleaner], ['second cleaner', s.secondCleaner], ['contract crew member', s.crew], ['second crew member', s.crew2],
  ['contractor without an engagement', s.outsider], ['accountant (records bills, pays)', s.accountant], ['finance approver', s.financeApprover], ['storekeeper', s.storekeeper],
  ['maintenance supervisor (owns repairs)', s.maintenance], ['other temple sanitation supervisor', s.otherTempleSupervisor], ['other temple executive officer', s.otherOfficer],
  ['Ministry district reviewer', s.ministry1], ['Ministry other district reviewer', s.ministry2], ['Ministry state reader', s.state], ['Ministry rule decider', s.ruleDecider], ['Ministry proposer', s.operator], ['Ministry approver', s.regApprover],
];

test('sanitation: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const world = await sanitationContractWorld();
  const { h, names, sessions, records, temple, today } = world;
  names.set(temple, '{temple a}');
  const tomorrow = new Date(Date.parse(today + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  const pages = sanitationPages(records, temple);
  const seen: Record<string, Record<string, unknown>> = {}, union: Record<string, { forms: string[]; links: string[] }> = {};
  for (const [role, session] of sanitationRoles(sessions)) {
    const own: Record<string, unknown> = seen[role] = {}, all = union[role] = { forms: [], links: [] } as { forms: string[]; links: string[] };
    const forms = new Set<string>(), links = new Set<string>();
    let nav: string[] | undefined;
    for (const url of pages) {
      const r = await h.request(url, session);
      const key = plain(url, names).replace(today, '{today}').replace(tomorrow, '{tomorrow}');
      if (r.status !== 200) { own[key] = { status: r.status }; continue; }
      const body = /<main\b[\s\S]*<\/main>/.exec(r.text)?.[0] ?? r.text;
      nav ??= linksOf(r.text.replace(body, ''), names);
      const f = formsOf(r.text, names), l = linksOf(body, names);
      own[key] = { status: 200, forms: f, links: l };
      for (const x of f) forms.add(JSON.stringify(x));
      for (const x of l) links.add(x.replace(today, '{today}').replace(tomorrow, '{tomorrow}'));
    }
    own.navigation = nav ?? [];
    all.forms = [...forms].sort(); all.links = [...links].sort();
  }
  const text = JSON.stringify(seen, null, 1) + '\n', baseline = JSON.stringify(union, null, 1) + '\n';
  if (process.env.UPDATE_SANITATION_CONTRACT === '1') writeFileSync(fixture, text);
  if (process.env.UPDATE_SANITATION_BASELINE === '1' || (process.env.UPDATE_SANITATION_CONTRACT === '1' && !existsSync(baselineFile))) writeFileSync(baselineFile, baseline);
  if (process.env.UPDATE_SANITATION_CONTRACT === '1' || process.env.UPDATE_SANITATION_BASELINE === '1') return;
  if (process.env.SANITATION_CONTRACT_OUT) { writeFileSync(process.env.SANITATION_CONTRACT_OUT, text); writeFileSync(process.env.SANITATION_CONTRACT_OUT + '.baseline', baseline); return; }
  // 1. Per role: everything it could do and open before the redesign, and nothing more (the original addresses are still visited above).
  const base = JSON.parse(readFileSync(baselineFile, 'utf8')), cur = JSON.parse(baseline);
  const lost: string[] = [];
  // The day navigation moved from the board to the Rounds page; the redesign adds list pages and links to item pages (a dead link is caught by the
  // gap-hunt test, which opens every link of every role).
  const moved = (x: string) => x.replace(/^\/temple\/sanitation\?from=/, '/temple/sanitation/rounds?from=').replace(/^(\/ministry\/sanitation\/rules)\?jurisdiction=[\w-]+$/, '$1');
  const newOk = /^\/temple\/sanitation(\/[^?]*)?(\?.*)?$/;
  for (const role of Object.keys(base)) {
    const gone = (kind: 'forms' | 'links') => base[role][kind].map((x: string) => kind === 'links' ? moved(x) : x).filter((x: string) => !cur[role][kind].map((y: string) => kind === 'links' ? moved(y) : y).includes(x));
    const gained = (kind: 'forms' | 'links') => cur[role][kind].map((y: string) => kind === 'links' ? moved(y) : y).filter((x: string) => !base[role][kind].map((y: string) => kind === 'links' ? moved(y) : y).includes(x));
    for (const k of ['forms', 'links'] as const) {
      for (const x of gone(k)) lost.push(`${role} lost a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
      for (const x of gained(k)) if (!(k === 'links' && newOk.test(x))) lost.push(`${role} gained a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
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
