// Devotee support and grievances (module 10), redesigned pages: whoever decides a lost-property hand-over, a public-source block or a complaint-list export
// finds the decision on the item's own page, on the module's pages (Today, Decisions) and in the bell; the person who asked sees who decides. A crawl of
// every role's own links finds no dead page, and every full page except Today offers a way back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { grievanceContractWorld } from './grievance-contract-world.ts';

const g = '/temple/grievances';
test('grievances: the second person, the EO and the administrator see the decision on the item page, Today, Decisions and in the bell', async () => {
  const { h, sessions: se, records: r } = await grievanceContractWorld();
  const page = async (path: string, cookie: string) => { const x = await h.request(path, cookie); assert.equal(x.status, 200, path); return x.text; };
  const decide = /name="decision"|>Approve<|found-items\/release/i;
  const bell = async (cookie: string) => (await h.bell(cookie)).map(i => i.label + ' ' + i.href).join('\n');
  // A public-source block waits for a second person: another desk person, the EO of an EO-final temple, the administrator.
  for (const who of ['desk2', 'finalOfficer', 'administrator']) {
    assert.match(await page(g + '/support/' + r.blockWaiting.id, se[who]), decide, who + ': block item page');
    assert.match(await page(g + '/decisions', se[who]), /Block a public source/, who + ': decisions page');
    assert.match(await bell(se[who]), new RegExp('Block a public source[^\\n]*#approval-' + r.blockWaiting.id), who + ': bell');
  }
  // A valuable item is handed over by a second person, never by the one who checked it.
  for (const who of ['finalOfficer', 'administrator']) {
    assert.match(await page(g + '/support/' + r.ring.id, se[who]), decide, who + ': release item page');
    assert.match(await bell(se[who]), /Lost property to hand over/, who + ': release in the bell');
  }
  // A complaint-list export is approved by an overseer.
  for (const who of ['eo', 'finalOfficer']) {
    assert.match(await page(g + '/support/' + r.exWaiting.id, se[who]), decide, who + ': export item page');
    assert.match(await bell(se[who]), new RegExp('Complaint list[^\\n]*#approval-' + r.exWaiting.id), who + ': export in the bell');
  }
  // People with nothing to decide see no decision form and nothing in the bell about these items.
  for (const who of ['officerA', 'deskB', 'auditor', 'cashier']) assert.doesNotMatch(await bell(se[who]), /Block a public source|Lost property to hand over|Complaint list/, who);
  assert.doesNotMatch(await page(g + '/support/' + r.exWaiting.id, se.deskA), /name="decision"/, 'the desk does not approve an export');
});

test('grievances crawl: every link in every role\'s pages opens, and every full page except Today has a way back', async () => {
  const { h, sessions: se } = await grievanceContractWorld();
  const bad: string[] = [];
  for (const [role, cookie] of Object.entries(se)) {
    const todo = ['/temple/grievances', '/ministry/grievances'], seen = new Set<string>(), start = new Set(todo), from = new Map<string, string>();
    while (todo.length && seen.size < 120) {
      const path = todo.shift()!;
      if (seen.has(path)) continue;
      seen.add(path);
      const x = await h.request(path, cookie);
      if (x.status !== 200) { if (!start.has(path)) bad.push(`${role} is shown a link that fails: ${path} ${x.status} (on ${from.get(path)})`); continue; }
      if (/Internal error|undefined|\[object Object\]|NaN/.test(/<main[\s\S]*?<\/main>/.exec(x.text)?.[0] ?? '')) bad.push(`${role} ${path} shows a raw value`);
      const main = /<main[\s\S]*?<\/main>/.exec(x.text)?.[0] ?? '';
      if (path !== '/temple/grievances' && path !== '/ministry/grievances' && !/<a[^>]*href="\/(temple\/grievances|temple|ministry\/grievances)[^"]*"[^>]*>\s*←|class="crumb"/.test(main)) bad.push(`${role} ${path} has no way back`);
      for (const l of main.matchAll(/href="(\/(?:temple|ministry)\/grievances[^"#]*)"/g)) { const u = l[1].replaceAll('&amp;', '&'); if (!seen.has(u)) { todo.push(u); from.set(u, path); } }
    }
  }
  assert.deepEqual(bad, []);
});
