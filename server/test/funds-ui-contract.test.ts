// Baseline for the mytemple UI/UX work: what each role can see and do on every donations and hundi page, recorded from the application
// before any screen changes (test/fixtures/funds-ui-contract.json). Layout, wording and styling are not recorded. What is recorded:
//   - whether the page opens for the role (status);
//   - every form: where it posts, its fixed values, and each field with its type, whether it is required, its limits and its choices;
//   - every link inside the page body, and every donations or hundi destination in the navigation.
// A redesigned screen must keep all of it: no form, field, rule or link may disappear and no role may gain one.
// Re-record only for an approved functional change: UPDATE_FUNDS_CONTRACT=1 node --test test/funds-ui-contract.test.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { demoGrantApprover, demoLogin, demoModuleAdmin, demoSecondCustodian } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { fundWorld } from './fund-world.ts';

const fixture = new URL('./fixtures/funds-ui-contract.json', import.meta.url);
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const has = (tag: string, name: string) => new RegExp(`\\s${name}(?=[\\s=>/])`).test(tag);
const limits = ['pattern', 'minlength', 'maxlength', 'inputmode', 'accept', 'data-required-modes'];
type Names = Map<string, string>;
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function plain(value: string, names: Names) {
  return value.replace(uuid, id => names.get(id) ?? '{id}').replace(/\b(don|hun)-[\w-]{16}(?![\w-])/g, '$1-{key}').replace(/\b\d{4}-\d{2}-\d{2}\b/g, '{day}').replaceAll('&amp;', '&');
}
function formsOf(html: string, names: Names) {
  return [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map(([f]) => {
    const open = /<form\b[^>]*>/.exec(f)![0];
    const fixed: Record<string, string> = {}, fields: Record<string, Record<string, unknown>> = {};
    for (const [tag] of f.matchAll(/<(?:input|textarea)\b[^>]*>/g)) {
      const name = attr(tag, 'name'), type = tag.startsWith('<textarea') ? 'textarea' : attr(tag, 'type') ?? 'text';
      if (!name) continue;
      if (type === 'hidden') { fixed[name] = plain(attr(tag, 'value') ?? '', names); continue; }
      const field = fields[name] ??= { type, ...(has(tag, 'required') ? { required: true } : {}), ...Object.fromEntries(limits.filter(l => attr(tag, l) !== undefined).map(l => [l, attr(tag, l)])) };
      if (type === 'radio' || type === 'checkbox') (field.choices ??= [] as string[], field.choices as string[]).push(plain(attr(tag, 'value') ?? 'on', names) + (has(tag, 'checked') ? ' (chosen)' : ''));
    }
    for (const [, tag, body] of f.matchAll(/(<select\b[^>]*>)([\s\S]*?)<\/select>/g)) {
      fields[attr(tag, 'name')!] = { type: 'select', ...(has(tag, 'required') ? { required: true } : {}), choices: [...body.matchAll(/<option\b[^>]*>/g)].map(([x]) => attr(x, 'value') ?? '') };
    }
    for (const [tag] of f.matchAll(/<button\b[^>]*>/g)) if (attr(tag, 'name')) (fields[attr(tag, 'name')!] ??= { type: 'button', choices: [] as string[] }).choices = [attr(tag, 'value')];
    return { action: plain(attr(open, 'action') ?? '', names), method: attr(open, 'method') ?? 'get', fixed, fields };
  }).filter(f => /donation|hundi|funds/.test(f.action)).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
}
const fundLink = /^\/(temple|ministry|audit)\/(donations|hundi|funds|notices\/funds|heritage\/items)/;
const linksOf = (html: string, names: Names) => [...new Set([...html.matchAll(/<(?:a|img)\b[^>]*\s(?:href|src)="([^"]+)"/g)].map(m => plain(m[1], names)).filter(h => fundLink.test(h)))].sort();

test('donations and hundi: each role keeps every page, form, field, rule and link it had before the redesign', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const names: Names = new Map();
  const ok = (r: { status: number; text: string; json: () => Record<string, any> }) => { assert.ok(r.status < 300, r.text); return r.json(); };
  const call = async (path: string, who: string, body: object) => ok(await w.h.request(path, who, body));
  // ---- One record in every state a screen can show. ----
  const receipt = async (label: string, fields: object = {}) => { const r = ok(await w.donate('a', { ...fields })).receipt; names.set(r.id, '{receipt ' + label + '}'); return r; };
  const bank = async (label: string, ids: string[], amount: string) => { const r = ok(await w.remit('a', ids, amount)).remittance; names.set(r.id, '{deposit ' + label + '}'); return r; };
  const plainReceipt = await receipt('not banked');
  const anonymous = await receipt('anonymous', { donorKind: 'anonymous', donor: undefined });
  const asked = await receipt('correction asked');
  await call('/v1/funds/corrections', w.counter.a, { receipt: asked.id, action: 'void', reason: 'Recorded twice by mistake' });
  const voided = await receipt('cancelled');
  const void1 = await call('/v1/funds/corrections', w.counter.a, { receipt: voided.id, action: 'void', reason: 'Recorded twice by mistake' });
  await call('/v1/funds/corrections/decide', w.reviewer.a, { correction: void1.correction.id, decision: 'approve', reason: 'Synthetic decision' });
  const short = await receipt('in a short deposit'), shortDeposit = await bank('short', [short.id], '400');
  const banked = await receipt('banked'), exact = await bank('exact', [banked.id], '501');
  const certAsked = await receipt('certificate asked'), certIssued = await receipt('certificate issued');
  await bank('for certificates', [certAsked.id, certIssued.id], '1002');
  const c1 = await call('/v1/funds/certificates', w.accountant.a, { receipt: certAsked.id }), c2 = await call('/v1/funds/certificates', w.accountant.a, { receipt: certIssued.id });
  names.set(c1.certificate.id, '{certificate asked}'); names.set(c2.certificate.id, '{certificate issued}');
  await call('/v1/funds/certificates/decide', w.reviewer.a, { certificate: c2.certificate.id, decision: 'issue', reason: 'Synthetic decision' });

  const boxes: Record<string, string> = {}, counts: Record<string, string> = {};
  const opened = async (label: string, fields: object = {}) => {
    const b = await w.box('a'); names.set(b.id, '{box ' + label + '}'); boxes[label] = b.id;
    const o = ok(await w.open(b.id, { sealFound: b.seal.number, ...fields })).opening; names.set(o.id, '{count ' + label + '}'); counts[label] = o.id;
    return o;
  };
  const sealed = await w.box('a'); names.set(sealed.id, '{box sealed}'); boxes.sealed = sealed.id;
  const retired = await w.box('a'); names.set(retired.id, '{box retired}'); boxes.retired = retired.id;
  await call('/v1/hundi/boxes/update', w.hundi.a, { box: retired.id, location: 'Synthetic sanctum entrance', fund: 'general', status: 'retired', reason: 'No longer in use here' });
  await opened('being counted');
  const draft = await opened('saved as draft'); ok(await w.count(draft.id, { n500: '2' }, { intent: 'draft' }));
  const broken = await opened('seal broken', { sealIntact: 'no', note: 'Seal was cut on arrival' }); ok(await w.count(broken.id));
  const waiting = await opened('waiting for witness'); ok(await w.count(waiting.id));
  const disputed = await opened('disputed'); ok(await w.count(disputed.id)); ok(await w.witness(disputed.id, w.reviewer.a, '5000', 'dispute', 'Two notes are missing'));
  const witnessed = async (label: string, extra: object = {}) => { const o = await opened(label); ok(await w.count(o.id, undefined, { ...extra })); ok(await w.witness(o.id, w.admin.a, '5730')); return o; };
  await witnessed('ready to reseal');
  const closed = await witnessed('resealed', { finds: ['gold', 'silver', 'jewellery', 'other'].map((category, i) => ({ category, description: 'Synthetic find ' + (i + 1), quantity: '1' })) }); ok(await w.finalize(closed.id));
  const deposit = (opening: string, amount: string) => call('/v1/hundi/openings/remit', w.accountant.a, { opening, reference: 'HDEP-' + amount, depositedOn: w.today, amount });
  const difference = await witnessed('deposit differs'); ok(await w.finalize(difference.id)); await deposit(difference.id, '5000');
  const done = await witnessed('banked'); ok(await w.finalize(done.id)); await deposit(done.id, '5730');
  for (const x of w.h.fundStore.data.openings.values()) for (const problem of x.exceptions) names.set(problem.id, '{problem ' + problem.kind + '}');

  const finds = [...w.h.fundStore.data.valuables.values()].sort((a, b) => a.description < b.description ? -1 : 1), states = ['awaiting custody', 'in custody', 'being moved', 'disposal asked'];
  assert.equal(finds.length, 4);
  finds.forEach((v, i) => names.set(v.id, '{valuable ' + states[i] + '}'));
  for (const v of finds.slice(1)) await call('/v1/hundi/valuables/custody', w.custodian, { valuable: v.id, registerRef: 'VR-' + v.description.at(-1), location: 'Strong room A' });
  await call('/v1/hundi/valuables/transfer', w.custodian, { valuable: finds[2].id, to: demoSecondCustodian, location: 'Strong room B', reason: 'Moving to the new strong room' });
  await call('/v1/hundi/valuables/disposal', w.custodian, { valuable: finds[3].id, method: 'deposited_to_treasury', reason: 'Ordered by the department' });
  for (const c of w.h.fundStore.data.corrections.values()) names.set(c.id, '{correction ' + c.status + '}');
  for (const a of w.h.fundStore.data.alerts.values()) names.set(a.id, '{alert ' + a.source.kind + '}');
  const change = await call('/v1/funds/module/propose', w.operator, { temple: w.temple('b'), state: 'active', reason: 'Synthetic module change' });
  names.set(change.change.id, '{module change}');

  // ---- Every page, for every role. ----
  const donation = '/temple/donations', hundi = '/temple/hundi';
  const pages = [donation, donation + '/new', donation + '/corrections', donation + '/certificates', donation + '/reconcile', donation + '/ledger', hundi, hundi + '/boxes/new', hundi + '/valuables', '/temple/notices/funds',
    ...[plainReceipt, anonymous, asked, voided, short, banked, certAsked, certIssued].map(r => donation + '/receipts/' + r.id), donation + '/receipts/' + plainReceipt.id + '?purpose=donor_request', donation + '/receipts/' + plainReceipt.id + '/print',
    ...[shortDeposit, exact].map(r => donation + '/remittances/' + r.id), donation + '/certificates/' + c1.certificate.id + '/print', donation + '/certificates/' + c2.certificate.id + '/print',
    ...Object.values(boxes).flatMap(id => [hundi + '/boxes/' + id + '/edit']), hundi + '/boxes/' + sealed.id + '/open', ...Object.values(counts).map(id => hundi + '/openings/' + id),
    hundi + '/openings/' + counts.banked + '/acknowledgement', hundi + '/openings/' + counts['being counted'] + '/acknowledgement', ...finds.map(v => hundi + '/valuables/' + v.id)];
  const ministryPages = ['/ministry/funds', '/ministry/notices/funds'], auditPages = ['/audit/funds', '/audit/funds?ref=' + encodeURIComponent(plainReceipt.number)];
  w.minute();
  const cashier = await w.h.signIn(demoLogin, 'cashier@temple-a');
  // The roles a live temple runs on: one Hundi administrator, and an Executive Officer who holds the temple's final decisions.
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, w.h.clock().getTime(), true), id: role + '@final' }; w.h.accounts.get(login)!.assignments.push(a); return a.id; };
  const hundiAdmin = await w.h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'hundi-administrator'));
  const finalOfficer = await w.h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  const roles: [string, string, string[]][] = [
    ['donation counter worker', w.counter.a, pages], ['cashier', cashier, pages], ['hundi counter', w.hundi.a, pages], ['accountant', w.accountant.a, pages], ['finance approver', w.reviewer.a, pages],
    ['executive officer', w.officer, pages], ['appointed administrator', w.admin.a, pages], ['hundi administrator', hundiAdmin, pages], ['executive officer with final decisions', finalOfficer, pages], ['asset custodian', w.custodian, pages], ['second custodian', w.custodian2, pages], ['asset valuer', w.valuer, pages],
    ['auditor', w.auditor, [...pages, ...auditPages]], ['gate verifier (no access)', w.gate, pages], ['other temple accountant', w.accountant.b, pages],
    ['Ministry proposer', w.operator, ministryPages], ['Ministry approver', w.approver, ministryPages], ['Ministry approver, other district', w.approverDist2, ministryPages], ['Ministry finance', w.ministryFinance, [...ministryPages, ...auditPages]],
  ];
  const seen: Record<string, Record<string, unknown>> = {};
  for (const [role, session, list] of roles) {
    const own: Record<string, unknown> = seen[role] = {};
    let nav: string[] | undefined;
    for (const url of list) {
      const r = await w.h.request(url, session);
      const key = plain(url, names).replace(encodeURIComponent(plainReceipt.number), '{receipt number}');
      if (r.status !== 200) { own[key] = { status: r.status }; continue; }
      const body = /<main\b[\s\S]*<\/main>/.exec(r.text)?.[0] ?? r.text;
      nav ??= linksOf(r.text.replace(body, ''), names);
      own[key] = { status: 200, forms: formsOf(r.text, names), links: linksOf(body, names) };
    }
    own.navigation = nav ?? [];
  }
  const text = JSON.stringify(seen, null, 1).replace(/\{day\}T[\d:.]+Z/g, '{time}') + '\n';
  if (process.env.UPDATE_FUNDS_CONTRACT === '1') { writeFileSync(fixture, text); return; }
  const before = JSON.parse(readFileSync(fixture, 'utf8')), now = JSON.parse(text);
  const changed: string[] = [];
  for (const role of new Set([...Object.keys(before), ...Object.keys(now)])) for (const url of new Set([...Object.keys(before[role] ?? {}), ...Object.keys(now[role] ?? {})])) {
    try { assert.deepEqual(now[role]?.[url], before[role]?.[url]); } catch (e) { changed.push(`${role} · ${url}\n${String((e as Error).message).slice(0, 700)}`); }
  }
  assert.equal(changed.length, 0, `${changed.length} page(s) changed what a role can see or do:\n\n` + changed.slice(0, 8).join('\n\n'));
});
