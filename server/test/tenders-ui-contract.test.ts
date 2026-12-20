// Baseline for the mytemple UI/UX work on Tenders, contracts and works (module 16): what each role can see and do on every module-16 page, recorded from the
// application before any screen changes (test/fixtures/tenders-ui-contract.json), and the union of everything each role could do and open// anywhere in the module (test/fixtures/tenders-ui-baseline.json, recorded once, never re-recorded for a redesign).
// Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every module-16 destination in the navigation.
// A redesigned screen may move a form to another page, but no form, field, rule or link may disappear from the role, and no role may gain one:
// the second check compares the union per role with the baseline and fails on any difference.
// Re-record the per-page file only for a layout change: UPDATE_TENDERS_CONTRACT=1 node --test test/tenders-ui-contract.test.ts
// Re-record the baseline only for a functional change that Shashi decided: UPDATE_TENDERS_BASELINE=1 (list it as a decision).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { tendersContractWorld } from './tenders-contract-world.ts';
import type { Names } from './tenders-contract-world.ts';

const fixture = new URL('./fixtures/tenders-ui-contract.json', import.meta.url);
const baselineFile = new URL('./fixtures/tenders-ui-baseline.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(tnd|ven|bid|vbid|clr|chl|rc|con|wc|amd|msr|mb|wb|def|rt)-[\w-]{8,}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(tenders|works|hospitality\/(module|rules))\b/;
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
const ourLink = /^\/(temple\/(tenders|tender-market|procurement)|ministry\/tenders)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();

type Any = Record<string, any>;
type World = Awaited<ReturnType<typeof tendersContractWorld>>;
// The pages a role can open before the redesign (the original addresses stay valid after it).
export function tendersPages(r: World['records'], temple: string) {
  const t = '/temple/tenders', m = '/temple/tender-market', tender = (x: Any) => ['', '/lifecycle', '/bids', '/evaluation', '/award'].map(p => t + '/' + x.id + p);
  const contract = (x: Any) => ['', '/lifecycle', '/amendments', '/milestones', '/measurements', '/bills'].map(p => t + '/contracts/' + x.id + p);
  const tenders = [r.draft, r.routed, r.sanctioned, r.open1, r.cancelled, r.cancelled2, r.retender, r.tender1, r.tender2, r.tender3, r.tender4, r.tender5, r.tender6, r.tender7, r.tender8, r.tender9, r.tender10, r.tender11, r.tender12];
  return ['/temple', t, t + '/new', t + '/vendors/new', ...[r.v1, r.v2, r.v3, r.vPending, r.vDebarred, r.vRejected].map(v => t + '/vendors/' + v.id), ...tenders.flatMap(tender),
    ...[r.cDraft, r.cAccepted, r.c3, r.c4, r.c10].flatMap(contract),
    m, m + '/rate-contracts', m + '/concessions', m + '/rate-contract/' + r.rcDone.id, m + '/rate-contract/' + r.rcDraft.id, m + '/challenge/' + r.open5.id, m + '/challenge/' + r.done12.id,
    ...tenders.map(x => m + '/tender/' + x.id), '/temple/procurement',
    // Redesign pages: the same forms and links, split over short pages (appended when the redesign adds them).
    ...redesignPages(r),
    '/ministry', '/ministry/tenders', '/ministry/tenders/temples/' + temple, '/ministry/tenders/rules?jurisdiction=syn-dist-1', '/ministry/tenders/rules/TW-1?jurisdiction=syn-dist-1', '/ministry/tenders/rules/TW-12?jurisdiction=syn-dist-1', '/ministry/tenders/rules/TW-3?jurisdiction=syn-dist-1', '/ministry/tenders/rules/TW-5?jurisdiction=syn-dist-1'];
}
function redesignPages(_r: World['records']): string[] { return ['/temple/tenders/vendors']; }
export const tendersRoles = (s: World['sessions']): [string, string][] => [
  ['tenders administrator', s.administrator], ['executive officer with final decisions', s.finalOfficer], ['executive officer (ordinary seat)', s.executiveOfficer], ['appointed administrator (sanction, vendor checks)', s.sanction],
  ['procurement officer', s.officer], ['procurement officer of another temple', s.officerB], ['panel member (tender 1)', s.panel], ['second panel member (tender 1)', s.panelSecond], ['panel member bound to another tender', s.panelOther],
  ['award signer (tender 2)', s.signer], ['second award signer (tender 3)', s.signerSecond], ['award signer with a small limit (tender 2)', s.signerSmall],
  ['contractor, winner (tender 3)', s.contractor], ['contractor, bidder (tender 1)', s.contractorBid], ['contractor, challenger (tender 5)', s.contractorChallenger], ['contractor, contract waiting for acceptance (tender 8)', s.contractorAccept], ['contractor, tender open for bids (tender 13)', s.contractorOpen], ['contractor, concession bidder (tender 12)', s.contractorConcession], ['contractor, defect to rectify (tender 4)', s.contractorDefect],
  ['site engineer', s.engineer], ['works certifier', s.certifier], ['accountant', s.accountant], ['finance approver', s.finance], ['ticket cashier (no tenders job)', s.cashier],
  ['Ministry proposer', s.ministryOperator], ['Ministry approver', s.ministryApprover], ['Ministry rule decider', s.ministryRuleDecider], ['Ministry district reviewer', s.ministry1], ['Ministry other district reviewer', s.ministry2], ['Ministry state reader', s.ministryState],
];

test('tenders: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const world = await tendersContractWorld();
  const { h, names, sessions, records, temple, today } = world;
  names.set(temple, '{temple a}');
  const tomorrow = new Date(Date.parse(today + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  const pages = tendersPages(records, temple);
  const seen: Record<string, Record<string, unknown>> = {}, union: Record<string, { forms: string[]; links: string[] }> = {};
  for (const [role, session] of tendersRoles(sessions)) {
    const own: Record<string, unknown> = seen[role] = {}, all = union[role] = { forms: [], links: [] } as { forms: string[]; links: string[] };
    const forms = new Set<string>(), links = new Set<string>();
    let nav: string[] | undefined;
    for (const url of pages) {
      const r = await h.request(url, session);
      const key = plain(url, names).replace(today, '{today}').replace(tomorrow, '{tomorrow}');
      if (r.status !== 200) { own[key] = { status: r.status }; continue; }
      // The page body is the main area and, before the redesign, the right drawer that sat beside it.
      const main = /<main\b[\s\S]*<\/main>/.exec(r.text)?.[0] ?? r.text, drawer = /<aside data-drawer[\s\S]*?<\/aside>/.exec(r.text)?.[0] ?? '';
      const body = main + drawer;
      nav ??= linksOf(r.text.replace(main, '').replace(drawer, ''), names);
      const f = formsOf(r.text, names), l = linksOf(body, names);
      own[key] = { status: 200, forms: f, links: l };
      for (const x of f) forms.add(JSON.stringify(x));
      for (const x of l) links.add(x.replace(today, '{today}').replace(tomorrow, '{tomorrow}'));
    }
    own.navigation = nav ?? [];
    all.forms = [...forms].sort(); all.links = [...links].sort();
  }
  const text = JSON.stringify(seen, null, 1) + '\n', baseline = JSON.stringify(union, null, 1) + '\n';
  if (process.env.UPDATE_TENDERS_CONTRACT === '1') writeFileSync(fixture, text);
  if (process.env.UPDATE_TENDERS_BASELINE === '1' || (process.env.UPDATE_TENDERS_CONTRACT === '1' && !existsSync(baselineFile))) writeFileSync(baselineFile, baseline);
  if (process.env.UPDATE_TENDERS_CONTRACT === '1' || process.env.UPDATE_TENDERS_BASELINE === '1') return;
  if (process.env.TENDERS_CONTRACT_OUT) { writeFileSync(process.env.TENDERS_CONTRACT_OUT, text); writeFileSync(process.env.TENDERS_CONTRACT_OUT + '.baseline', baseline); return; }
  // 1. Per role: everything it could do and open before the redesign, and nothing more (the original addresses are still visited above).
  const base = JSON.parse(readFileSync(baselineFile, 'utf8')), cur = JSON.parse(baseline);
  // Links the redesign adds on purpose: the vendor register page and the two anchors of the Today board.
  const newLinks = /^\/temple\/tenders(\/vendors(\?.*)?|#(tenders|contracts))?$/;
  const lost: string[] = [];
  for (const role of Object.keys(base)) {
    const gone = (kind: 'forms' | 'links') => base[role][kind].filter((x: string) => !cur[role][kind].includes(x));
    const gained = (kind: 'forms' | 'links') => cur[role][kind].filter((x: string) => !base[role][kind].includes(x));
    for (const k of ['forms', 'links'] as const) {
      // Decision flagged: a contractor's back link goes to "My contract", because contractors cannot open the tender page (it was a 403).
      for (const x of gone(k)) if (!(k === 'links' && /^contractor/.test(role) && /^\/temple\/tenders\/\{tender TND-\d+\}$/.test(x))) lost.push(`${role} lost a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
      for (const x of gained(k)) if (!(k === 'links' && newLinks.test(x))) lost.push(`${role} gained a ${k.slice(0, -1)}: ${x.slice(0, 400)}`);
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
