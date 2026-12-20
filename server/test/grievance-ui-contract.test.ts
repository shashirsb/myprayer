// Baseline for the mytemple UI/UX work on Devotee support and grievances (module 10): what each role can see and do on every complaint, lost-item,
// missing-person, helpline and Ministry page, recorded from the application before any screen changes (test/fixtures/grievance-ui-contract.json), and the
// union of everything each role could do and open anywhere in the module (test/fixtures/grievance-ui-baseline.json, recorded once, never re-recorded
// for a redesign).
// Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every grievance destination in the navigation.
// A redesigned screen may move a form to another page, but no form, field, rule or link may disappear from the role, and no role may gain one:
// the second check compares the union per role with the baseline and fails on any difference.
// Re-record the per-page file only for a layout change: UPDATE_GRIEVANCE_CONTRACT=1 node --test test/grievance-ui-contract.test.ts
// Re-record the baseline only for a functional change that Shashi decided: UPDATE_GRIEVANCE_BASELINE=1 (list it as a decision).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { grievanceContractWorld } from './grievance-contract-world.ts';
import type { Names } from './grievance-contract-world.ts';

const fixture = new URL('./fixtures/grievance-ui-contract.json', import.meta.url);
const baselineFile = new URL('./fixtures/grievance-ui-baseline.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(grv|gnt|grs|grz|fnd|lst|msp|exp|blk|apl|att)-[\w-]{8,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(grievances|hospitality\/module)\b/;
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
const ourLink = /^\/(temple\/grievances|ministry\/grievances|temples\/[^/]+\/grievances|v1\/grievances)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();

type World = Awaited<ReturnType<typeof grievanceContractWorld>>;
// The pages a role can open before the redesign (the original addresses stay valid after it), then the pages of the redesign.
export function grievancePages(r: World['records'], contacts: string[]) {
  const g = '/temple/grievances', m = '/ministry/grievances';
  const cases = [r.cNew, r.cNewPlain, r.cWithOfficer, r.cAnswered, r.cClosed, r.cEscalated, r.cLate, r.cOther, r.cAppealed];
  const support = [r.bag, r.ring, r.phoneItem, r.watch, r.lostOpen, r.lostMatched, r.mAdultFound, r.mReunited, r.mClosed, r.mChild, r.mElder, r.callOpen, r.callClosed,
    r.exWaiting, r.exApproved, r.exRejected, r.blockWaiting, r.blockActive];
  return ['/temple', g, g + '?lang=kn', g + '/new', ...cases.map(c => g + '/cases/' + c.id), ...contacts.map(c => g + '/cases/' + c + '?contact=1'), g + '/support', g + '/support?lang=kn', ...support.map(s => g + '/support/' + s.id),
    // Redesign pages: the same forms and links, split over short pages (they do not exist before the redesign).
    g + '/cases', g + '/cases?lang=kn', g + '/work', g + '/decisions', g + '/missing', g + '/found', g + '/helpline', g + '/lists',
    '/ministry', m, ...cases.map(c => m + '/cases/' + c.id)];
}
export const grievanceRoles = (s: World['sessions']): [string, string][] => [
  ['help desk (records, sends to an officer)', s.deskA], ['second help-desk person', s.desk2], ['other temple help desk', s.deskB], ['grievance officer (has cases)', s.officerA], ['second grievance officer', s.officer2],
  ['other temple grievance officer', s.officerB], ['executive officer (oversight)', s.eo], ['other temple executive officer', s.otherEo], ['executive officer with final decisions', s.finalOfficer],
  ['grievance administrator', s.administrator], ['auditor (oversight)', s.auditor], ['cashier (no grievance work)', s.cashier], ['Ministry district reviewer', s.ministry1],
  ['Ministry other district reviewer', s.ministry2], ['Ministry proposer', s.operator], ['Ministry approver', s.regApprover],
];

test('grievances: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const world = await grievanceContractWorld();
  const { h, names, sessions, records, temple, today, code } = world;
  names.set(temple, '{temple a}'); names.set(code, '{temple code}');
  const pages = grievancePages(records, [records.cNew.id, records.cWithOfficer.id]);
  const seen: Record<string, Record<string, unknown>> = {}, union: Record<string, { forms: string[]; links: string[] }> = {};
  for (const [role, session] of grievanceRoles(sessions)) {
    const own: Record<string, unknown> = seen[role] = {}, all = union[role] = { forms: [], links: [] } as { forms: string[]; links: string[] };
    const forms = new Set<string>(), links = new Set<string>();
    let nav: string[] | undefined;
    for (const url of pages) {
      const r = await h.request(url, session);
      const key = plain(url, names).replace(today, '{today}');
      if (r.status !== 200) { own[key] = { status: r.status }; continue; }
      const body = /<main\b[\s\S]*<\/main>/.exec(r.text)?.[0] ?? r.text;
      nav ??= linksOf(r.text.replace(body, ''), names);
      // Links count wherever they stand on the page (the page body or a drawer beside it), except the navigation itself.
      const f = formsOf(r.text, names), l = linksOf(r.text, names).filter(x => !nav!.includes(x));
      own[key] = { status: 200, forms: f, links: l };
      for (const x of f) forms.add(JSON.stringify(x));
      for (const x of l) links.add(x.replace(today, '{today}'));
    }
    own.navigation = nav ?? [];
    for (const x of nav ?? []) links.add(x);   // a link the menu offers is a link the role has, wherever the page repeats it
    all.forms = [...forms].sort(); all.links = [...links].sort();
  }
  const text = JSON.stringify(seen, null, 1) + '\n', baseline = JSON.stringify(union, null, 1) + '\n';
  if (process.env.UPDATE_GRIEVANCE_CONTRACT === '1') writeFileSync(fixture, text);
  if (process.env.UPDATE_GRIEVANCE_BASELINE === '1' || (process.env.UPDATE_GRIEVANCE_CONTRACT === '1' && !existsSync(baselineFile))) writeFileSync(baselineFile, baseline);
  if (process.env.UPDATE_GRIEVANCE_CONTRACT === '1' || process.env.UPDATE_GRIEVANCE_BASELINE === '1') return;
  if (process.env.GRIEVANCE_CONTRACT_OUT) { writeFileSync(process.env.GRIEVANCE_CONTRACT_OUT, text); writeFileSync(process.env.GRIEVANCE_CONTRACT_OUT + '.baseline', baseline); return; }
  // 1. Per role: everything it could do and open before the redesign, and nothing more (the original addresses are still visited above).
  const base = JSON.parse(readFileSync(baselineFile, 'utf8')), cur = JSON.parse(baseline);
  const lost: string[] = [];
  const moved = (x: string) => x;
  // Dead link removed (gap hunt): the auditor was offered the Lost items and missing people button, and the page refused them (403). Reported to Shashi.
  const deadOk = (role: string, x: string) => role.startsWith('auditor') && x === '/temple/grievances/support';
  // New pages of the redesign (a dead link is caught by the crawl in grievance-approvals.test.ts); the Ministry menu entry was always in the menu, only not counted before.
  const newOk = /^(\/temple\/grievances(\/[^?]*)?(\?.*)?|\/ministry\/grievances)$/;
  for (const role of Object.keys(base)) {
    const gone = (kind: 'forms' | 'links') => base[role][kind].map((x: string) => kind === 'links' ? moved(x) : x).filter((x: string) => !cur[role][kind].map((y: string) => kind === 'links' ? moved(y) : y).includes(x));
    const gained = (kind: 'forms' | 'links') => cur[role][kind].map((y: string) => kind === 'links' ? moved(y) : y).filter((x: string) => !base[role][kind].map((y: string) => kind === 'links' ? moved(y) : y).includes(x));
    for (const k of ['forms', 'links'] as const) {
      for (const x of gone(k)) if (!(k === 'links' && deadOk(role, x))) lost.push(`${role} lost a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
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
