// Jewellery & Heritage (module 15): screens render per role in the right drawer, every form posts to a known route; the sweep raises overdue and
// escalation notices; lineage runs from the hundi find or the intake through every custody step. Clock: Sunday 2027-01-10 10:00 IST.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityRoutes } from '../src/hospitality-http.ts';
import { heritageWorld } from './heritage-world.ts';

const actionsOf = (html: string) => [...html.matchAll(/<form[^>]*>/g)].map(m => m[0]).filter(tag => /method="post"/.test(tag)).map(tag => /action="([^"]+)"/.exec(tag)![1]);

test('temple and Ministry screens render for each role; every form posts to a known route; other temples and Ministry scopes are refused', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const issue = await w.issued(v.id);
  const insp = (await w.ok(w.req('/v1/heritage/inspections', w.p.valuer.a, { requestKey: w.next('jin'), scope: 'all' }), 201)).inspection;
  const cov = (await w.ok(w.req('/v1/heritage/coverages', w.p.accountant.a, { requestKey: w.next('jcv'), insurer: 'SYN-INSURER-1', items: v.id, sumInsured: '45000', premium: '900', startDay: w.day(-1), endDay: w.day(200) }), 201)).coverage;
  const inc = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: v.id, kind: 'damage', discoveredAt: w.local(-1), description: 'Synthetic damage for screens' }), 201)).incident;
  const seen = new Set<string>();
  const page = async (path: string, who: string, status = 200) => {
    const r = await w.req(path, who);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 200));
    for (const a of actionsOf(r.text)) { seen.add(a); assert.ok(Object.hasOwn(hospitalityRoutes, a) || a.startsWith('/v1/hundi/') || a.startsWith('/v1/hospitality/'), 'unknown form action ' + a + ' on ' + path); }
    return r.text;
  };
  // The module's pages: Today (or My work), then one short page per job; each keeps the tables it had on the single register page.
  const register = await page('/temple/heritage/register', w.p.custodian2.a);
  assert.match(register, new RegExp(`data-heritage-item="${v.registerNumber.replace(/[/]/g, '\\/')}"`));
  assert.match(register, /data-heritage-items/);
  const jobs: [string, string, string][] = [['rituals', 'issues', 'data-heritage-issues'], ['inspections', 'inspections', 'data-heritage-inspections'], ['incidents', 'discrepancies', ''],
    ['incidents', 'loss-and-damage', 'data-heritage-incidents'], ['insurance', 'insurance-cover', 'data-heritage-coverages']];
  for (const [path, id, attr] of jobs) { const text = await page('/temple/heritage/' + path, w.p.custodian2.a); assert.ok(text.includes('id="' + id + '"') && text.includes(attr), path + ' ' + id); }
  assert.match(await page('/temple/heritage/rituals', w.p.custodian2.a), /data-tab-attention="true" data-issue-status=/);
  assert.match(await page('/temple/heritage', w.p.custodian2.a), /data-heritage-board/);
  for (const path of ['valuation', 'history', 'work']) await page('/temple/heritage/' + path, w.p.valuer.a);
  assert.match(await page('/temple/heritage/new', w.p.clerk.a), /data-form="heritage-intake"/);
  assert.doesNotMatch(await page('/temple/heritage/new', w.p.valuer.a), /data-form="heritage-intake"/, 'a valuer does not record intake');
  const item = await page('/temple/heritage/items/' + v.id, w.p.valuer.a);
  assert.match(item, /data-form="heritage-value"/);
  await page('/temple/heritage/items/' + v.id, w.p.custodian2.a);
  const issueText = await page('/temple/heritage/issues/' + issue.id, w.p.custodian2.a);
  assert.match(issueText, /data-form="heritage-issue-handover"/);
  assert.match(await page('/temple/heritage/issues/' + issue.id, w.p.admin.a), /Authorised|authorised/);
  await page('/temple/heritage/inspections/' + insp.id, w.p.valuer.a);
  await page('/temple/heritage/inspections/new', w.p.valuer.a);
  await page('/temple/heritage/coverages/' + cov.id, w.p.finance.a);
  await page('/temple/heritage/coverages/new', w.p.accountant.a);
  await page('/temple/heritage/incidents/' + inc.id, w.p.finance.a);
  await page('/temple/heritage/notifications', w.p.custodian2.a);
  // A priest sees only what is issued to them.
  const priest = await page('/temple/heritage', w.p.priest.a);
  assert.match(priest, /data-heritage-recipient-only/);
  assert.doesNotMatch(priest, /data-heritage-items/);
  assert.ok([403, 404].includes((await w.req('/temple/heritage/items/' + v.id, w.p.priest2.a)).status), 'another priest does not see the item');
  // Another temple: the item drawer is not found; Ministry: the screens render for the right district only.
  assert.ok([403, 404].includes((await w.req('/temple/heritage/items/' + v.id, w.p.clerk.b)).status));
  const ministry = await page('/ministry/heritage', w.p.ministry1);
  assert.match(ministry, /Synthetic Temple A/);
  await page('/ministry/heritage/temples/syn-temple-a', w.p.ministry1);
  assert.ok([403, 404].includes((await w.req('/ministry/heritage/temples/syn-temple-a', w.p.ministry2)).status));
  await page('/ministry/heritage/rules?jurisdiction=syn-dist-1', w.p.operator);
  assert.ok(seen.size >= 8, [...seen].join(' '));
});

test('sweep: an overdue return and an unanswered discrepancy raise notices and escalate once', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const i = await w.issued(v.id);
  await w.ok(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: i.id, weight: '412.500', condition: 'good' }));
  await w.ok(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: i.id }));
  await w.hours(12);
  await w.h.hospitality.sweep();
  assert.equal((await w.detail('issue', i.id, w.p.custodian2.a)).doc.overdueAt !== undefined, true);
  const mine = await w.ok(w.req('/v1/heritage/notifications', w.p.custodian2.a));
  assert.ok(mine.notifications.some((n: any) => /overdue/i.test(n.title)), JSON.stringify(mine));
  await w.h.hospitality.sweep();
  const again = await w.ok(w.req('/v1/heritage/notifications', w.p.custodian2.a));
  assert.equal(again.notifications.filter((n: any) => /overdue/i.test(n.title)).length, mine.notifications.filter((n: any) => /overdue/i.test(n.title)).length, 'notified once');
  // The recipient returns late; the custodian receives it; the overdue flag stays on the record as history.
  await w.ok(w.req('/v1/heritage/issues/return', w.p.priest.a, { issue: i.id, note: 'Returned late after the festival' }));
  await w.ok(w.req('/v1/heritage/issues/receive', w.p.custodian2.a, { issue: i.id, weight: '400.000', condition: 'good', note: 'Weight is low' }));
  const open = (await w.ok(w.req('/v1/heritage', w.p.custodian2.a))).discrepancies.filter((d: any) => d.status === 'open');
  assert.equal(open.length, 1);
  await w.jump(9 * 86_400_000);
  await w.h.hospitality.sweep();
  const d = (await w.detail('discrepancy', open[0].id, w.p.custodian2.a)).doc;
  assert.equal(d.escalation, 'temple');
  await w.jump(8 * 86_400_000);
  await w.h.hospitality.sweep();
  assert.equal((await w.detail('discrepancy', open[0].id, w.p.custodian2.a)).doc.escalation, 'ministry');
  // The Ministry sees the escalated discrepancy by number and register number only.
  const view = await w.ok(w.req('/v1/ministry/heritage/temple?id=syn-temple-a', w.p.ministry1));
  assert.ok(view.discrepancies.some((x: any) => x.escalation === 'ministry'));
});

test('lineage: every step from intake through custody, valuation, issue and return is on the item history and in the evidence chain', async () => {
  const w = await heritageWorld();
  const v = await w.valued();
  const i = await w.issued(v.id);
  await w.ok(w.req('/v1/heritage/issues/handover', w.p.custodian2.a, { issue: i.id, weight: '412.500', condition: 'good' }));
  await w.ok(w.req('/v1/heritage/issues/acknowledge', w.p.priest.a, { issue: i.id }));
  await w.ok(w.req('/v1/heritage/issues/return', w.p.priest.a, { issue: i.id, note: 'Returned after the procession' }));
  await w.ok(w.req('/v1/heritage/issues/receive', w.p.custodian2.a, { issue: i.id, weight: '412.500', condition: 'good', note: 'Matches' }));
  const item = await w.item(v.id);
  const actions = item.history.map((h: { action: string }) => h.action);
  for (const a of ['intake_recorded', 'valued']) assert.ok(actions.includes(a), a + ' in ' + actions.join(','));
  assert.equal(item.source.kind, 'gift');
  assert.ok(item.source.intakeNumber.includes('JHI-'));
  const events = (await w.h.events()).filter(e => e.record === v.id || e.record === i.id).map(e => e.action);
  for (const a of ['heritage.intake.record', 'heritage.valuation.record', 'heritage.issue.authorise', 'heritage.issue.handover', 'heritage.issue.acknowledge', 'heritage.issue.return.offer', 'heritage.issue.return.receive']) assert.ok(events.includes(a), a + ' in ' + events.join(','));
  // The item drawer data carries the same trail for the right drawer.
  const detail = await w.ok(w.req('/v1/heritage/item?id=' + v.id, w.p.clerk.a));
  assert.ok(detail.events.length >= 5);
});
