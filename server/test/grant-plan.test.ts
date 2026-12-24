import assert from 'node:assert/strict';
import test from 'node:test';
import type { Account } from '../src/access.ts';
import { planGrant, applyPlan } from '../dev/grant-plan.ts';

const now = new Date('2026-12-24T00:00:00Z');
const seat = (id: string, role: string, permissions: string[], extra: Record<string, unknown> = {}) => ({ id, role, institution: 'kar-tm1', permissions, validFrom: new Date('2026-01-01T00:00:00Z'), eoFinal: true, ...extra });
const account = (id: string, assignments: ReturnType<typeof seat>[]) => ({ id, synthetic: true, assignments }) as unknown as Account;
const roles = ['ticketing-administrator', 'executive-officer', 'ritual-lead', 'ritual-worker'];

test('sankalpa.read upgrade: only live seats of the named roles whose template allows it; existing permissions kept; a second run plans nothing', () => {
  const rows = [
    account('admin', [seat('a1', 'ticketing-administrator', ['ticket.lookup'])]),
    account('eo', [seat('e1', 'executive-officer', ['tariff.read'])]),
    account('cashier', [seat('c1', 'cashier', ['ticket.issue'])]),
    account('gate', [seat('g1', 'gate-verifier', ['admission.scan'])]),
    account('revoked', [seat('r1', 'ticketing-administrator', ['ticket.lookup'], { revoked: true })]),
    account('expired', [seat('x1', 'ticketing-administrator', ['ticket.lookup'], { validUntil: new Date('2026-06-01T00:00:00Z') })]),
    account('already', [seat('h1', 'ticketing-administrator', ['ticket.lookup', 'sankalpa.read'])]),
    account('two', [seat('t1', 'cashier', ['ticket.issue']), seat('t2', 'ritual-worker', ['ritual.read'], { eoFinal: false })]),
  ];
  const plan = planGrant(rows, roles, ['sankalpa.read'], now);
  const who = plan.map(p => p.row.id).sort();
  assert.ok(who.includes('admin') && who.includes('eo'), 'administrator and EO are upgraded: ' + who);
  for (const unrelated of ['cashier', 'gate', 'revoked', 'expired', 'already']) assert.ok(!who.includes(unrelated), unrelated + ' must not be touched');
  assert.ok(!plan.find(p => p.row.id === 'two')?.seats.some(s => s.id === 't1'), 'a cashier seat held by the same person is not touched');
  // apply, keep what was there, and a second pass is a no-op
  const updated = rows.map(r => { const p = plan.find(x => x.row.id === r.id); return p ? ({ ...r, assignments: applyPlan(r, p.seats) }) as Account : r; });
  const admin = updated.find(r => r.id === 'admin')!; assert.deepEqual([...admin.assignments[0].permissions].sort(), ['sankalpa.read', 'ticket.lookup']);
  assert.equal(planGrant(updated, roles, ['sankalpa.read'], now).length, 0, 'running the upgrade twice changes nothing');
  assert.deepEqual(planGrant(rows, roles, ['not.a.permission'], now), [], 'a permission the role template does not allow is never added');
});
