// Roles and approvals simplification (owner's decision 2026-12-14): retired roles, their new holders, and the EO-final decisions that
// stay with the supervisor on the spot or the procurement sanctioner. Requester and decider are still always different people.
import assert from 'node:assert/strict';
import test from 'node:test';
import { allRoles, assignableRoles, grantedPermissions, retiredRoles, roleDecision, roleTemplate } from '../src/roles.ts';
import type { Assignment } from '../src/roles.ts';

const now = new Date('2026-12-14T10:00:00Z');
const day = 86400000;
const seat = (role: string, extra: Partial<Assignment> = {}): Assignment => ({ id: role, role, institution: 'temple-a', jurisdiction: 'dist-1', eoFinal: true,
  permissions: [...roleTemplate(role, true)], validFrom: new Date(now.getTime() - day), ...extra });
const order = (permission: string) => ({ reference: 'SYN-ORDER-' + permission, permission, validFrom: new Date(now.getTime() - day), validUntil: new Date(now.getTime() + 30 * day) });
const place = (extra = {}) => ({ institution: 'temple-a', jurisdiction: 'dist-1', initiatorPersonId: 'requester', amountMinor: 100_00, ...extra });

test('retired roles are hidden from new grants but keep their templates, and their powers live in the role they moved to', () => {
  for (const [retired, into] of Object.entries(retiredRoles)) {
    assert.ok(allRoles().includes(retired), retired + ' still known, so grants already issued keep working');
    assert.ok(!assignableRoles().includes(retired), retired + ' not offered');
    const moved = roleTemplate(retired).filter(p => !roleTemplate(into).includes(p));
    // A photo enrolment reference is recorded through staff.account.create, which the access administrator holds.
    assert.deepEqual(moved, retired === 'photo-enrollment-operator' ? ['photo.enroll'] : [], retired + ' -> ' + into);
  }
  assert.ok(roleTemplate('access-administrator').includes('staff.account.create'));
});

test('EO-final tender: the EO sanctions the estimate and the procurement sanctioner signs the award, never the same person', () => {
  const eo = seat('executive-officer', { authority: [order('purchase.request.approve')] });
  const sanctioner = seat('procurement-sanctioner', { caseId: 'TND-1', authority: [order('tender.award')] });
  assert.ok(roleDecision(eo, 'purchase.request.approve', place(), 'eo', now), 'EO sanctions the estimate');
  assert.equal(roleDecision(eo, 'tender.award', place({ caseId: 'TND-1' }), 'eo', now), null, 'EO does not sign the award');
  assert.ok(roleDecision(sanctioner, 'tender.award', place({ caseId: 'TND-1' }), 'sunil', now), 'sanctioner signs the award');
  assert.equal(roleDecision(sanctioner, 'tender.award', place({ caseId: 'TND-2' }), 'sunil', now), null, 'only the tender it is bound to');
  assert.equal(roleDecision(sanctioner, 'tender.award', place({ caseId: 'TND-1', initiatorPersonId: 'sunil' }), 'sunil', now), null, 'never its own request');
  assert.equal(roleDecision(seat('procurement-sanctioner', { caseId: 'TND-1' }), 'tender.award', place({ caseId: 'TND-1' }), 'sunil', now), null, 'needs a department order');
});

test('EO-final day-to-day decisions stay with the supervisor on the spot, never the requester; money and policy stay with the EO', () => {
  const ticketing = seat('ticketing-supervisor', { authority: [order('ticket.reprint.approve'), order('admission.exception.approve')] });
  const rooms = seat('accommodation-supervisor', { authority: [order('room.block.approve')] });
  for (const p of ['ticket.reprint.approve', 'admission.exception.approve']) {
    assert.ok(roleDecision(ticketing, p, place(), 'vidya', now), p);
    assert.equal(roleDecision(ticketing, p, place({ initiatorPersonId: 'vidya' }), 'vidya', now), null, p + ' not own request');
  }
  assert.ok(roleDecision(rooms, 'room.block.approve', place(), 'vidya', now));
  for (const p of ['refund.approve', 'tariff.approve', 'policy.approve', 'purchase.request.approve', 'contract.payment.approve', 'staff.assignment.approve'])
    assert.deepEqual(allRoles().filter(r => roleTemplate(r, true).includes(p) && !['deputy-commissioner'].includes(r)), ['executive-officer'], p);
  // The supervisor registers devices; the counter clerk issues donation receipts at their own counter.
  assert.ok(grantedPermissions(ticketing).includes('device.register'));
  assert.ok(roleTemplate('cashier', true).includes('donation.receipt.issue'));
});
