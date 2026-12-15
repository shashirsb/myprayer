// One Ministry officer (ML-1, src/ministry-line.ts; Shashi 2026-12-15 "DC-only I want as default behaviour"): with nothing switched on, the
// District Commissioner decides every Ministry request alone and the other Ministry seats hold nothing. Cascading approval returns only with
// MYPRAYER_MINISTRY_APPROVALS=cascade, and then every stored grant works exactly as before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { grantedPermissions, roleDecision, roleTemplate } from '../src/roles.ts';
import type { Assignment } from '../src/roles.ts';
import { ministryCascade, setMinistryCascade, soleOfficerRole } from '../src/ministry-line.ts';

const now = new Date('2026-12-15T10:00:00Z');
const day = 86400000;
const order = (permission: string) => ({ reference: 'SYN-ORDER-' + permission, permission, validFrom: new Date(now.getTime() - day), validUntil: new Date(now.getTime() + 30 * day) });
const ministrySeat = (role: string, extra: Partial<Assignment> = {}): Assignment => ({ id: role, role, institution: 'ka-state', jurisdiction: 'dist-1',
  permissions: [...roleTemplate(role)], validFrom: new Date(now.getTime() - day), ...extra });
const atMinistry = (extra = {}) => ({ institution: 'ka-state', jurisdiction: 'dist-1', initiatorPersonId: 'eo-1', amountMinor: 0, ...extra });

test('DC-only is the default when nothing is switched on', () => {
  const was = ministryCascade();
  try {
    setMinistryCascade(false);
    // The stored DC grant (only his own permissions) now holds every Ministry decision.
    const dcGrant = ministrySeat(soleOfficerRole);
    assert.ok(grantedPermissions(dcGrant).includes('registry.approve'));
    assert.ok(grantedPermissions(dcGrant).includes('registry.propose'));
    assert.ok(!grantedPermissions(dcGrant).includes('governance.case.vote'), 'committee votes stay with committees');
    // Every other Ministry seat holds nothing; temple seats are untouched.
    for (const role of ['registry-operator', 'registry-approver', 'assistant-commissioner', 'hrice-commissioner', 'catalogue-reviewer'])
      assert.deepEqual(grantedPermissions(ministrySeat(role)), [], role);
    assert.ok(grantedPermissions({ ...ministrySeat('executive-officer'), institution: 'temple-a' }).length > 0);
  } finally { setMinistryCascade(was); }
});

test('the DC decides alone, under his own instrument, and never without one', () => {
  const was = ministryCascade();
  try {
    setMinistryCascade(false);
    const dc = ministrySeat(soleOfficerRole, { authority: [order('staff.assignment.approve')] });
    // A temple's request: he approves it under his District Commissioner instrument.
    assert.equal(roleDecision(dc, 'registry.approve', atMinistry(), 'dc-1', now)?.authorityReference, 'SYN-ORDER-staff.assignment.approve');
    // His own proposal (no second officer exists): he decides it too.
    assert.ok(roleDecision(dc, 'registry.approve', atMinistry({ initiatorPersonId: 'dc-1' }), 'dc-1', now));
    // No current instrument: no decision.
    assert.equal(roleDecision(ministrySeat(soleOfficerRole), 'registry.approve', atMinistry(), 'dc-1', now), null);
    const expired = { ...order('staff.assignment.approve'), validUntil: new Date(now.getTime() - 1) };
    assert.equal(roleDecision(ministrySeat(soleOfficerRole, { authority: [expired] }), 'registry.approve', atMinistry(), 'dc-1', now), null);
    // Another Ministry seat decides nothing, whatever it holds.
    assert.equal(roleDecision(ministrySeat('registry-approver', { authority: [order('registry.approve')] }), 'registry.approve', atMinistry(), 'ra-1', now), null);
  } finally { setMinistryCascade(was); }
});

test('switching cascade on brings every stored grant back exactly', () => {
  const was = ministryCascade();
  try {
    setMinistryCascade(true);
    const dc = ministrySeat(soleOfficerRole, { authority: [order('staff.assignment.approve')] });
    assert.ok(!grantedPermissions(dc).includes('registry.approve'), 'the DC holds only his own permissions again');
    const approver = ministrySeat('registry-approver', { authority: [order('registry.approve')] });
    assert.ok(roleDecision(approver, 'registry.approve', atMinistry(), 'ra-1', now));
    assert.equal(roleDecision(approver, 'registry.approve', atMinistry({ initiatorPersonId: 'ra-1' }), 'ra-1', now), null, 'never his own request');
  } finally { setMinistryCascade(was); }
});
