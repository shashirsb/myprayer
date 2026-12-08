// Jewellery & Heritage (module 15): inspections and discrepancy follow-up, insurance cover with the simulated insurer, loss and damage incidents.
import assert from 'node:assert/strict';
import test from 'node:test';
import { heritageWorld } from './heritage-world.ts';

test('inspection: independent inspector, countersignature by a different person, missing item raises a discrepancy then an incident', async () => {
  const w = await heritageWorld();
  const a = await w.valued(), b = await w.valued({ description: 'Synthetic silver abhisheka vessel', material: 'silver', kind: 'ritual-vessel' }, '15000');
  // The custodian holds the items and may not inspect them (JH-5).
  await w.refused(w.req('/v1/heritage/inspections', w.p.custodian2.a, { requestKey: w.next('jin'), scope: 'all' }), 403, 'inspector_holds_items');
  const insp = (await w.ok(w.req('/v1/heritage/inspections', w.p.valuer.a, { requestKey: w.next('jin'), scope: 'all' }), 201)).inspection;
  assert.equal(insp.lines.length, 2);
  // Submitting before every line is recorded is refused; someone else cannot record lines.
  await w.refused(w.req('/v1/heritage/inspections/submit', w.p.valuer.a, { inspection: insp.id }), 409, 'inspection_incomplete');
  await w.refused(w.req('/v1/heritage/inspections/line', w.p.clerk.a, { inspection: insp.id, valuable: a.id, outcome: 'present', condition: 'good', weight: '412.500', location: 'Strongroom' }), 403, 'not_inspector');
  await w.ok(w.req('/v1/heritage/inspections/line', w.p.valuer.a, { inspection: insp.id, valuable: a.id, outcome: 'present', condition: 'good', weight: '412.500', location: 'Synthetic strongroom' }));
  const missing = await w.ok(w.req('/v1/heritage/inspections/line', w.p.valuer.a, { inspection: insp.id, valuable: b.id, outcome: 'missing', note: 'Not in the cabinet where the register places it' }));
  assert.equal(missing.discrepancies.length, 1);
  const disc = missing.discrepancies[0];
  assert.equal(disc.kind, 'missing');
  await w.ok(w.req('/v1/heritage/inspections/submit', w.p.valuer.a, { inspection: insp.id }));
  // Countersignature: not the inspector (same person as the valuer is not an administrator anyway), by the appointed administrator.
  const counter = await w.ok(w.req('/v1/heritage/inspections/countersign', w.p.admin.a, { inspection: insp.id, decision: 'countersign', note: 'Synthetic countersignature' }));
  assert.equal(counter.inspection.status, 'countersigned');
  assert.ok((await w.item(a.id)).lastInspectedAt);
  // Discrepancy follow-up: only the owner (the custodian) responds; a missing item must go to an incident before it can close.
  await w.refused(w.req('/v1/heritage/discrepancies/respond', w.p.clerk.a, { discrepancy: disc.id, action: 'explained', explanation: 'Synthetic explanation by the wrong person' }), 403, 'not_discrepancy_owner');
  await w.refused(w.req('/v1/heritage/discrepancies/respond', w.p.custodian2.a, { discrepancy: disc.id, action: 'explained', explanation: 'Synthetic explanation of a missing item' }), 409, 'incident_required');
  const inc = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: b.id, kind: 'loss', discoveredAt: w.local(-1), description: 'Item cannot be found after a full search of the strongroom' }), 201)).incident;
  const resp = await w.ok(w.req('/v1/heritage/discrepancies/respond', w.p.custodian2.a, { discrepancy: disc.id, action: 'incident', incident: inc.id, explanation: 'Item cannot be found; incident reported' }));
  assert.equal(resp.discrepancy.response.incidentId, inc.id);
  assert.equal((await w.item(b.id)).status, 'lost');
  // The discrepancy cannot be closed while the incident is open.
  await w.refused(w.req('/v1/heritage/discrepancies/decide', w.p.finance.a, { discrepancy: disc.id, decision: 'close', reason: 'Synthetic closure too early' }), 409, 'incident_not_closed');
  // Recovery by the custodian, then independent closure by the finance approver (not the reporter or custodian).
  await w.ok(w.req('/v1/heritage/incidents/note', w.p.finance.a, { incident: inc.id, note: 'Searched the strongroom with two staff' }));
  await w.ok(w.req('/v1/heritage/incidents/recover', w.p.custodian2.a, { incident: inc.id, weight: '800.000', condition: 'good', note: 'Found in the wrong cabinet' }));
  await w.refused(w.req('/v1/heritage/incidents/close', w.p.custodian2.a, { incident: inc.id, outcome: 'recovered', reason: 'Synthetic self closure' }), 403, 'permission_denied');
  const closed = await w.ok(w.req('/v1/heritage/incidents/close', w.p.finance.a, { incident: inc.id, outcome: 'recovered', reason: 'Item recovered and verified' }));
  assert.equal(closed.incident.status, 'closed');
  assert.equal((await w.item(b.id)).status, 'in_custody');
  await w.ok(w.req('/v1/heritage/discrepancies/decide', w.p.finance.a, { discrepancy: disc.id, decision: 'close', reason: 'Incident closed and item recovered' }));
});

const cover = (w: Awaited<ReturnType<typeof heritageWorld>>, items: string[], fields: Record<string, unknown> = {}, who = w.p.accountant.a) => w.req('/v1/heritage/coverages', who, {
  requestKey: w.next('jcv'), insurer: 'SYN-INSURER-1', items: items.join(','), sumInsured: '45000', premium: '900', startDay: w.day(-10), endDay: w.day(300), ...fields });

test('insurance: proposed by the accountant, approved by a different person, bound through the simulated insurer; a claim follows a loss', async () => {
  const w = await heritageWorld();
  const a = await w.valued();
  const unvalued = await w.received();
  await w.refused(cover(w, [unvalued.id]), 409, 'item_not_valued');
  const proposed = (await w.ok(cover(w, [a.id]), 201)).coverage;
  assert.equal(proposed.status, 'proposed');
  // Binding before approval, self approval and an unrelated role are all refused.
  await w.refused(w.req('/v1/heritage/coverages/bind', w.p.accountant.a, { coverage: proposed.id }), 409, 'invalid_coverage_state');
  await w.refused(w.req('/v1/heritage/coverages/decide', w.p.clerk.a, { coverage: proposed.id, decision: 'approve', reason: 'Synthetic wrong role' }), 403, 'permission_denied');
  await w.ok(w.req('/v1/heritage/coverages/decide', w.p.finance.a, { coverage: proposed.id, decision: 'approve', reason: 'Synthetic independent approval' }));
  const bound = await w.ok(w.req('/v1/heritage/coverages/bind', w.p.accountant.a, { coverage: proposed.id }));
  assert.equal(bound.coverage.status, 'bound');
  assert.match(bound.coverage.binding.policyReference, /^SYN-POL/);
  // Overlapping cover for the same item is refused.
  await w.refused(cover(w, [a.id]), 409, 'item_already_covered');
  // A loss, a claim with the simulated insurer, a settlement; write-off needs the independent approver.
  const inc = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: a.id, kind: 'theft', policeReference: 'FIR-SYN-001/2027', discoveredAt: w.local(-2),
    description: 'Synthetic theft from the strongroom discovered at morning count' }), 201)).incident;
  await w.refused(w.req('/v1/heritage/incidents/claim', w.p.custodian2.a, { incident: inc.id, coverage: proposed.id }), 403, 'permission_denied');
  const claim = await w.ok(w.req('/v1/heritage/incidents/claim', w.p.accountant.a, { incident: inc.id, coverage: proposed.id }));
  assert.match(claim.incident.claim.insurerRef, /^SYN-CLM/);
  const settled = await w.ok(w.req('/v1/heritage/incidents/claim/decide', w.p.accountant.a, { incident: inc.id, outcome: 'settled' }));
  assert.equal(settled.incident.claim.status, 'settled');
  await w.refused(w.req('/v1/heritage/incidents/close', w.p.custodian2.a, { incident: inc.id, outcome: 'written_off', reason: 'Synthetic self write-off' }), 403, 'permission_denied');
  const closed = await w.ok(w.req('/v1/heritage/incidents/close', w.p.finance.a, { incident: inc.id, outcome: 'written_off', reason: 'Not recovered; claim settled by the insurer' }));
  assert.equal(closed.incident.status, 'written_off');
  assert.equal((await w.item(a.id)).status, 'written_off');
});

test('theft without a police reference and a second open incident are refused; damage sets the condition and repair restores it', async () => {
  const w = await heritageWorld();
  const a = await w.valued();
  await w.refused(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: a.id, kind: 'theft', discoveredAt: w.local(-1), description: 'Synthetic theft without a complaint reference' }), 400, 'police_reference_required');
  const dmg = (await w.ok(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: a.id, kind: 'damage', discoveredAt: w.local(-1), description: 'Synthetic dent found on the crown while cleaning' }), 201)).incident;
  await w.refused(w.req('/v1/heritage/incidents', w.p.custodian2.a, { requestKey: w.next('jld'), valuable: a.id, kind: 'damage', discoveredAt: w.local(-1), description: 'Synthetic second report on the same item' }), 409, 'incident_already_open');
  assert.equal((await w.item(a.id)).condition, 'damaged');
  await w.ok(w.req('/v1/heritage/incidents/repair', w.p.custodian2.a, { incident: dmg.id, condition: 'good', workReference: 'WO-SYN-1', note: 'Dent removed by the temple goldsmith' }));
  const closed = await w.ok(w.req('/v1/heritage/incidents/close', w.p.finance.a, { incident: dmg.id, outcome: 'repaired', reason: 'Repair verified against the register' }));
  assert.equal(closed.incident.status, 'closed');
  assert.equal((await w.item(a.id)).condition, 'good');
});

test('renewal: cover ending within the notice period is flagged and notified once; renewal is proposed, approved and bound by different people, and replaces the flag', async () => {
  const w = await heritageWorld();
  const a = await w.valued();
  const first = (await w.ok(cover(w, [a.id], { startDay: w.day(-340), endDay: w.day(20) }), 201)).coverage;
  await w.ok(w.req('/v1/heritage/coverages/decide', w.p.finance.a, { coverage: first.id, decision: 'approve', reason: 'Synthetic independent approval' }));
  await w.ok(w.req('/v1/heritage/coverages/bind', w.p.accountant.a, { coverage: first.id }));
  const overview = await w.ok(w.req('/v1/heritage', w.p.accountant.a));
  assert.equal(overview.insurance[a.id].state, 'renewal_due');
  await w.h.hospitality.sweep(); await w.h.hospitality.sweep();
  const inbox = await w.ok(w.req('/v1/heritage/notifications', w.p.accountant.a));
  assert.equal(inbox.notifications.filter((n: { title: string }) => /renewal/i.test(n.title)).length, 1, 'one renewal notice');
  // The renewal starts the day after the current cover ends and is a separate record that points back to it.
  const renewal = (await w.ok(w.req('/v1/heritage/coverages/renew', w.p.accountant.a, { coverage: first.id, requestKey: w.next('jcv'), startDay: w.day(21), endDay: w.day(385), sumInsured: '48000', premium: '950' }), 201)).coverage;
  assert.equal(renewal.renewalOf, first.id);
  assert.equal(renewal.status, 'proposed');
  await w.refused(w.req('/v1/heritage/coverages/bind', w.p.accountant.a, { coverage: renewal.id }), 409, 'invalid_coverage_state');
  await w.ok(w.req('/v1/heritage/coverages/decide', w.p.finance.a, { coverage: renewal.id, decision: 'approve', reason: 'Synthetic renewal approval' }));
  const bound = await w.ok(w.req('/v1/heritage/coverages/bind', w.p.accountant.a, { coverage: renewal.id }));
  assert.equal(bound.coverage.status, 'bound');
  assert.equal((await w.ok(w.req('/v1/heritage', w.p.accountant.a))).insurance[a.id].state, 'covered', 'a bound renewal clears the renewal flag');
});
