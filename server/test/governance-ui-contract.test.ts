// Baseline for the mytemple UI/UX work on Staff & Governance (module 17): what each role can see and do on every case, court order, committee,
// resolution, meeting, audit objection, inspection, delegation, worker, shift, payroll, budget and Ministry governance page, recorded from the
// application before any screen changes (test/fixtures/governance-ui-contract.json). Users & Roles and Staff access were redesigned earlier and are not recorded here.
// Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every assets or maintenance destination in the navigation.
// A redesigned screen must keep all of it: no form, field, rule or link may disappear and no role may gain one.
// Re-record only for an approved functional change: UPDATE_GOVERNANCE_CONTRACT=1 node --test test/governance-ui-contract.test.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { governanceWorld } from './governance-world.ts';
import type { Names } from './governance-world.ts';

const fixture = new URL('./fixtures/governance-ui-contract.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'min', 'max', 'inputmode', 'accept'];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  let v = value; for (const [k, label] of names) if (!/^[0-9a-f-]{36}$/.test(k)) v = v.replaceAll(k, label);
  return v.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b([a-z]{2,5})-[A-Za-z0-9_-]{16}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
const ours = /\/v1\/(governance|staffing|contract-labour|governance-automation)\b/;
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
const ourLink = /^\/(temple\/(governance|staffing|governance-automation)|ministry\/governance)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => ourLink.test(h)))].sort();


export function governancePages(r: Awaited<ReturnType<typeof governanceWorld>>['records'], temple: string) {
  const g = '/temple/governance', s = '/temple/staffing', m = '/ministry/governance';
  const ids = (base: string, ...xs: { id: string }[]) => xs.map(x => base + '/' + x.id);
  return ['/temple', g, g + '/committee', g + '/orders', g + '/objections', s + '/contract', s + '/team', s + '/pay', s + '/history', g + '/resolutions/new', g + '/meetings/new', g + '/findings/new', '/temple/governance-automation',
    ...ids(g + '/resolutions', r.resEffective, r.resPassed, r.resVoting, r.resProposed), ...ids(g + '/meetings', r.meetNoQuorum, r.meetSigned, r.meetHeld, r.meetOpen, r.meetScheduled),
    ...ids(g + '/findings', r.fOpen, r.fAnswered, r.fClosed, r.fOverdue), ...ids(g + '/directions', r.orderDone.directions[0], r.orderReported.directions[0], r.orderOpen.directions[0], r.orderStayed.directions[0]),
    ...ids(g + '/cases', r.caseDraft, r.caseRouted, r.caseReviewed, r.caseDecided, r.caseWithdrawn, r.caseCommittee, r.caseAdvice), ...ids(g + '/orders', r.orderDone.order, r.orderReported.order, r.orderOpen.order, r.orderStayed.order, r.orderVacated.order),
    s, s + '/org/new', ...ids(s + '/org', r.unit, r.boss, r.clerk), s + '/delegations/new', ...ids(s + '/delegations', r.dActive, r.dApproved, r.dProposed, r.dRevoked),
    s + '/workers/new', ...ids(s + '/workers', r.wStaff, r.wCrew, r.wVol, r.wIdle), s + '/shifts/new', ...ids(s + '/shifts', r.shDraft, r.shPub, r.shOpen, r.shNext), s + '/payroll/new', ...ids(s + '/payroll', r.payroll, r.pIssued),
    s + '/budgets/new', ...ids(s + '/budgets', r.bSuperseded, r.bRejected, r.bApproved, r.bProposed), s + '/labour/budget-new', s + '/labour/engage', ...ids(s + '/labour', r.labour, r.labourNext, r.engagement),
    m, m + '/cases', m + '/cases/new', m + '/orders/new', m + '/inspections/new', m + '/temples/' + temple,
    ...ids(m + '/cases', r.caseDraft, r.caseRouted, r.caseReviewed, r.caseDecided, r.caseWithdrawn, r.caseCommittee, r.caseAdvice), ...ids(m + '/orders', r.orderDone.order, r.orderReported.order, r.orderOpen.order, r.orderStayed.order, r.orderVacated.order),
    ...ids(m + '/directions', r.orderReported.directions[0], r.orderOpen.directions[0], r.orderStayed.directions[0])];
}

test('staff and governance: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const { h, names, sessions, records, temple } = await governanceWorld();
  names.set(temple, '{temple a}');
  const pages = governancePages(records, temple);
  const roles: [string, string][] = [
    ['executive officer', sessions.officer], ['executive officer of another temple', sessions.officerB], ['committee chair', sessions.chair], ['committee member', sessions.member1], ['committee member (second)', sessions.member2],
    ['trustee', sessions.trustee], ['auditor', sessions.auditor], ['second auditor', sessions.secondAuditor], ['grant approver', sessions.grant], ['module supervisor (roster office)', sessions.supervisor],
    ['module supervisor of another temple', sessions.supervisorB], ['accountant', sessions.accountant], ['appointed administrator', sessions.admin], ['worker (housekeeper)', sessions.worker],
    ['cashier (no access)', sessions.cashier], ['gate verifier (no access)', sessions.gate], ['kitchen lead (no access)', sessions.kitchen],
    ['department secretariat', sessions.secretariat], ['jurisdiction reviewer', sessions.reviewer], ['second jurisdiction reviewer', sessions.secondReviewer], ['reviewer of another district', sessions.reviewerOtherDistrict],
    ['commissioner', sessions.commissioner], ['sanctioner', sessions.sanctioner], ['state parishat member', sessions.parishat1], ['state parishat member (second)', sessions.parishat2], ['state parishat member (third)', sessions.parishat3], ['inspector', sessions.inspector], ['deputy commissioner', sessions.deputy],
    ['assistant commissioner', sessions.assistant], ['ministry auditor', sessions.ministryAuditor], ['state oversight reader', sessions.stateReader],
    ['Ministry proposer', sessions.operator], ['Ministry approver', sessions.approver], ['Ministry finance', sessions.ministryFinance],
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
  if (process.env.UPDATE_GOVERNANCE_CONTRACT === '1') { writeFileSync(fixture, text); return; }
  if (process.env.GOVERNANCE_CONTRACT_OUT) { writeFileSync(process.env.GOVERNANCE_CONTRACT_OUT, text); return; }
  const before = JSON.parse(readFileSync(fixture, 'utf8')), now = JSON.parse(text);
  const changed: string[] = [];
  for (const role of new Set([...Object.keys(before), ...Object.keys(now)])) for (const url of new Set([...Object.keys(before[role] ?? {}), ...Object.keys(now[role] ?? {})])) {
    try { assert.deepEqual(now[role]?.[url], before[role]?.[url]); } catch (e) { changed.push(`${role} · ${url}\n${String((e as Error).message).slice(0, 700)}`); }
  }
  assert.equal(changed.length, 0, `${changed.length} page(s) changed what a role can see or do:\n\n` + changed.slice(0, 8).join('\n\n'));
});

test('a person who opens a module-17 page that is not theirs in a browser gets the plain refusal page, not raw JSON', async () => {
  const { h, sessions } = await governanceWorld();
  for (const [url, session] of [['/temple/governance', sessions.cashier], ['/temple/staffing', sessions.gate], ['/temple/governance-automation', sessions.cashier], ['/ministry/governance', sessions.officer]] as const) {
    const r = await h.once(url, session, undefined, { 'sec-fetch-mode': 'navigate', accept: 'text/html' });
    assert.ok(r.status === 403 || r.status === 404, url + ' ' + r.status);
    assert.match(r.text, /<html/);
    assert.doesNotMatch(r.text, /^\{"error"/);
  }
});
