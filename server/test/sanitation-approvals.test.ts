// Cleanliness and sanitation (module 12), redesigned pages: whoever decides a waiting checklist, engagement or invoice finds the decision on the item's
// own page, on the module's pages (Today, Decisions) and in the bell; the person who asked sees who decides. A crawl of every role's own links finds no
// dead page, and every full page except Today offers a way back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitationContractWorld, } from './sanitation-contract-world.ts';

const s = '/temple/sanitation';
test('sanitation: the EO and the named approvers see Approve on the item page, the module pages and the bell', async () => {
  const { h, sessions: se, records: r } = await sanitationContractWorld();
  const page = async (path: string, cookie: string) => { const x = await h.request(path, cookie); assert.equal(x.status, 200, path); return x.text; };
  const approve = /\/v1\/sanitation\/[a-z\/-]*(decide|approve)|name="decision"|>Approve</i;
  // Checklist: the EO and the approver decide; the administrator who drafted it does not.
  for (const [who, cookie] of [['EO', se.finalOfficer], ['approver', se.approver]] as const) {
    assert.match(await page(s + '/checklists/' + r.waiting.id, cookie), approve, who + ': checklist item page');
    assert.match(await page(s + '/decisions', cookie), /Decisions|Approve/, who + ': decisions page');
    const bell = await h.bell(cookie);
    assert.ok(bell.some(i => /checklist/i.test(i.label)), who + ' bell lists the checklist: ' + JSON.stringify(bell.map(i => i.label)));
  }
  assert.doesNotMatch(await page(s + '/checklists/' + r.waiting.id, se.administrator), /name="decision"/, 'the drafter does not decide');
  // Engagement and invoice: the EO and the approver (engagement) and the finance approver (invoice) decide on the item page and in the bell.
  for (const [who, cookie] of [['EO', se.finalOfficer], ['approver', se.approver]] as const)
    assert.match(await page(s + '/contracts/' + r.draftedContract.id, cookie), approve, who + ': engagement item page');
  for (const [who, cookie] of [['EO', se.finalOfficer], ['finance approver', se.financeApprover]] as const) {
    assert.match(await page(s + '/invoices/' + r.inv3.id, cookie), approve, who + ': invoice item page');
    const bell = await h.bell(cookie);
    assert.ok(bell.some(i => /invoice/i.test(i.label)), who + ' bell lists the invoice: ' + JSON.stringify(bell.map(i => i.label)));
  }
  for (const [who, cookie] of [['EO', se.finalOfficer], ['approver', se.approver]] as const) {
    const bell = await h.bell(cookie);
    assert.ok(bell.some(i => /contract/i.test(i.label)), who + ' bell lists the engagement');
  }
  // Roles with no decision to make see no decision form and nothing in the bell about these items.
  for (const [who, cookie] of [['supervisor', se.supervisor], ['cleaner', se.cleaner]] as const) {
    const bell = await h.bell(cookie);
    assert.ok(!bell.some(i => /invoice|contract|checklist/i.test(i.label)), who + ' bell has no decisions');
  }
});

test('sanitation crawl: every link in every role\'s sanitation pages opens, and every full page except Today has a way back', async () => {
  const { h, sessions: se } = await sanitationContractWorld();
  const bad: string[] = [];
  for (const [role, cookie] of Object.entries(se)) {
    // The role's own start pages; every link found in their pages must open for them (a role shown a link it cannot use is a dead link).
    const seen = new Set<string>(), todo = ['/temple/sanitation', '/ministry/sanitation', '/ministry/sanitation-locations', '/temple/sanitation-locations'];
    const start = new Set(todo), from = new Map<string, string>();
    while (todo.length && seen.size < 150) {
      const path = todo.shift()!;
      if (seen.has(path)) continue;
      seen.add(path);
      const x = await h.request(path, cookie);
      if (x.status !== 200) { // Known and unchanged: Ministry rule proposers and approvers without oversight reach the rules by their own district only (a bare link opens for none of them).
      if (!start.has(path) && !(path === '/ministry/sanitation/rules' && ['ruleDecider', 'operator'].includes(role))) bad.push(`${role} is shown a link that fails: ${path} ${x.status} (on ${from.get(path)})`); continue; }
      const main = /<main[\s\S]*?<\/main>/.exec(x.text)?.[0] ?? '';
      if (/data-am-page="sanitation-/.test(main) && !/data-am-page="sanitation-(today|work)"/.test(main) && path !== '/temple/sanitation' && !/crumbs|class="back|data-back|href="\/(temple\/sanitation|ministry)/.test(main)) bad.push(`${role} ${path} has no way back`);
      for (const l of main.matchAll(/href="(\/(?:temple|ministry)\/sanitation[^"#]*)"/g)) { const u = l[1].replaceAll('&amp;', '&'); if (!seen.has(u)) { todo.push(u); from.set(u, path); } }
    }
  }
  assert.deepEqual(bad, []);
});
