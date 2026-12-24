// Online giving per fund (Red Team Phase 4, ChatGPT 2026-12-24). A fund is offered to devotees on the temple website only when ALL of these hold:
// Fund Collection is active, the temple's Online booking switch is on (src/devotee-http.ts), the fund is approved for online giving, and the
// approval is not suspended. Every fund starts with online giving off. The Hundi administrator (or the EO) asks, the EO approves, the District
// Commissioner approves. The EO may stop online giving of one fund at once (audited, the DC reads it); starting again goes to the DC. The same
// two-step line as an e-ticket offering (src/ticketing.ts proposeOnline), kept in the fund module's own store. Counter donations never read this.
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { FundRefusal, fundCore, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions } from './fund-core.ts';
import { fundDeciderRole, fundProposerRoles, fundRows } from './fund-heads.ts';
import { loadHeads } from './fund-heads-cache.ts';
import type { FundOnline, FundStore } from './funds-store.ts';
import { grantedPermissions, placeSeatsFor } from './roles.ts';
import type { Assignment } from './roles.ts';
import { testFundGate, testOnlineOpen } from './test-switches.ts';

const readPermissions = ['donation.receipt.issue', 'finance.reconcile', 'adjustment.approve', 'temple.operations.read'];
export const onlineKey = (institution: string, fundId: string) => institution + ':' + fundId;
// What the fund's online state means to a devotee page.
export const onlineStatus = (o: FundOnline | null | undefined) => !o?.enabled ? (o?.pending ? 'asked' : 'off') : o.suspended ? 'suspended' : 'on';

export function makeFundOnline(store: FundStore, access: FundAccess, options: FundOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, ownTemple, guarded, decide } = core;
  const seatsWith = (op: Awaited<ReturnType<typeof operation>>, institution: string, roles: string[]) =>
    op.actor.assignment ? placeSeatsFor(op.actor.assignment).filter((x: Assignment) => x.institution === institution && roles.includes(x.role)) : [];
  const fundOf = async (institution: string, fundId: unknown) => {
    const base = core.basePolicy(institution);
    if (!base || typeof fundId !== 'string') return null;
    const heads = await loadHeads(store, institution);
    return fundRows(base, heads).find(r => r.id === fundId) ?? null;
  };

  return {
    // Funds that devotees may give to online right now: in use, approved for online and not suspended. The temple switch and the module are checked by the caller.
    async openFunds(institution: string) {
      const base = core.basePolicy(institution);
      if (!base) return [];
      const heads = await loadHeads(store, institution);
      const rows = fundRows(base, heads).filter(r => r.state === 'active');
      // Test code only (src/test-switches.ts): every fund in use counts as approved, as the temple switch and the offerings do.
      if (testOnlineOpen() && !testFundGate()) return rows.map(r => ({ id: r.id, name: r.name, kind: r.kind }));
      const online = await store.find('fundOnline', { institution }, 500);
      const open = new Set(online.filter(o => o.enabled && !o.suspended).map(o => o.fundId));
      return rows.filter(r => open.has(r.id)).map(r => ({ id: r.id, name: r.name, kind: r.kind }));
    },

    // The Online giving page: every fund with its online state, what waits, and what this person may do.
    async view(session: string) {
      const op = await operation(session, 'funds.online.read');
      const { temple } = await ownTemple(op, readPermissions, true);
      const base = core.basePolicy(temple.id)!;
      const rows = fundRows(base, await loadHeads(store, temple.id));
      const online = new Map((await store.find('fundOnline', { institution: temple.id }, 500)).map(o => [o.fundId, o]));
      return {
        temple: { id: temple.id, name: temple.name }, personId: op.actor.personId,
        funds: rows.map(r => { const o = online.get(r.id) ?? null; return { id: r.id, name: r.name, state: r.state, status: onlineStatus(o), pending: o?.pending ?? null, suspended: o?.suspended ?? null, history: (o?.history ?? []).slice(-6) }; }),
        can: { propose: seatsWith(op, temple.id, fundProposerRoles).length > 0, eo: seatsWith(op, temple.id, [fundDeciderRole]).length > 0 },
      };
    },

    // Ask to turn online giving of one fund on or off. An EO's own ask is already approved at his step; it goes to the District Commissioner.
    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.online.propose');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const seats = seatsWith(op, temple.id, fundProposerRoles);
      if (!seats.length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const fund = await fundOf(temple.id, body.fund);
      if (!fund) return refuse(op, 'fund_not_found', 404, place, temple.id);
      const enable = body.enable === true || body.enable === 'true' || body.enable === 'yes' ? true : body.enable === false || body.enable === 'false' || body.enable === 'no' ? false : null;
      const reason = text(body.reason, 5, 250);
      if (enable === null) return refuse(op, 'invalid_setting', 400, place, fund.id);
      if (!reason) return refuse(op, 'invalid_setting_reason', 400, place, fund.id);
      if (enable && fund.state !== 'active') return refuse(op, 'fund_stopped', 409, place, fund.id);
      const eo = seats.find(s => s.role === fundDeciderRole);
      const at = op.at.toISOString(), by = op.actor.personId, id = onlineKey(temple.id, fund.id);
      return guarded(op, place, fund.id, async tx => {
        await core.activeIn(tx, temple.id);
        const cur = await tx.get('fundOnline', id);
        if (cur?.pending) throw new FundRefusal('online_change_pending', 409);
        if (enable === !!cur?.enabled) throw new FundRefusal('setting_unchanged', 409);
        const pending = { enable, proposedBy: by, proposedAt: at, reason, ...(eo ? { eo: { by, at, reason: 'Asked by the Executive Officer', own: true as const } } : {}) };
        const entry = { at, by, what: (enable ? 'asked to turn online giving on' : 'asked to turn online giving off') + (eo ? ' (Executive Officer)' : '') };
        if (!cur) {
          const doc: FundOnline = { id, institution: temple.id, ...(temple.jurisdiction ? { jurisdiction: temple.jurisdiction } : {}), fundId: fund.id, enabled: false, version: 1, pending, history: [entry], ...(op.actor.synthetic ? { synthetic: true } : {}) };
          if (await tx.insert('fundOnline', doc) === 'duplicate') throw new FundRefusal('online_change_pending', 409);
        } else if (!await tx.update('fundOnline', id, { version: cur.version }, { pending, version: cur.version + 1, history: [...cur.history, entry] })) throw new FundRefusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', place, fund.id, { fund: fund.id, online: enable, decisionReason: redactText(reason), next: eo ? 'district-commissioner' : 'executive-officer' }));
        return { fund: fund.id, pending: enable ? 'enable' : 'disable', next: eo ? 'district-commissioner' : 'executive-officer' };
      });
    },

    // Stage 1: the Executive Officer approves or sends back (never his own ask). Stage 2: the District Commissioner decides.
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.online.decide');
      const templeId = typeof body.temple === 'string' && /^[a-z0-9-]{3,64}$/.test(body.temple) ? body.temple : op.actor.assignment?.institution ?? '';
      const fundId = typeof body.fund === 'string' ? body.fund : '';
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      const found = templeId && fundId ? await store.get('fundOnline', onlineKey(templeId, fundId)) : null;
      const temple = found ? await options.registry.temple(found.institution) : null;
      if (!found || !temple) return refuse(op, 'online_change_not_found', 404);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const stage = found.pending?.eo ? 'dc' : 'eo';
      if (stage === 'eo') {
        if (!seatsWith(op, temple.id, [fundDeciderRole]).length || op.actor.assignment?.institution !== temple.id) return refuse(op, 'permission_denied', 403, place, fundId);
      } else {
        // The District Commissioner: Ministry authority over this temple's state and district, never the person who asked.
        const ministry = { id: temple.stateScope, jurisdiction: temple.jurisdiction };
        if (!decide(op, 'registry.approve', ministry, { initiatorPersonId: found.pending!.proposedBy, amountMinor: 0 })) {
          const self = found.pending!.proposedBy === op.actor.personId && decide(op, 'registry.approve', ministry, { initiatorPersonId: found.pending!.proposedBy + ':other', amountMinor: 0 });
          return refuse(op, self ? 'self_review_refused' : 'permission_denied', 403, place, fundId);
        }
      }
      if (!decision || !reason) return refuse(op, 'invalid_approval_reason', 400, place, fundId);
      if (!found.pending) return refuse(op, 'no_online_change_pending', 409, place, fundId);
      if (stage === 'eo' && found.pending.proposedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, fundId);
      const at = op.at.toISOString(), by = op.actor.personId, pending = found.pending;
      return guarded(op, place, fundId, async tx => {
        await core.activeIn(tx, temple.id);
        const cur = await tx.get('fundOnline', found.id);
        if (!cur?.pending || cur.version !== found.version) throw new FundRefusal('concurrent_change', 409);
        const entry = { at, by, what: `${stage === 'eo' ? 'Executive Officer' : 'District Commissioner'} ${decision === 'approve' ? 'approved' : 'sent back'}` };
        let set: Partial<FundOnline>, unset: string[] = [];
        if (decision === 'reject') { set = { version: cur.version + 1, history: [...cur.history, entry] }; unset = ['pending']; }
        else if (stage === 'eo') set = { pending: { ...pending, eo: { by, at, reason } }, version: cur.version + 1, history: [...cur.history, entry] };
        else {
          set = { enabled: pending.enable, version: cur.version + 1, decidedAt: at, history: [...cur.history, entry] };
          unset = ['pending', 'suspended'];
        }
        if (!await tx.update('fundOnline', cur.id, { version: cur.version }, set, unset)) throw new FundRefusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', place, fundId, { fund: fundId, stage, decision, online: pending.enable, resume: !!pending.resume, proposedBy: pending.proposedBy, decisionReason: redactText(reason) }));
        return { fund: fundId, stage, decision, next: decision === 'approve' && stage === 'eo' ? 'district-commissioner' : null,
          status: decision === 'approve' && stage === 'dc' ? (pending.enable ? 'on' : 'off') : onlineStatus(cur) };
      });
    },

    // The EO stops online giving of one fund at once (the DC reads it in the trail). Starting again is asked here and decided by the DC.
    async suspend(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.online.suspend');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      if (!seatsWith(op, temple.id, [fundDeciderRole]).length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const fund = await fundOf(temple.id, body.fund);
      const reason = text(body.reason, 5, 250);
      const resume = body.resume === true || body.resume === 'true';
      if (!fund) return refuse(op, 'fund_not_found', 404, place, temple.id);
      if (!reason) return refuse(op, 'invalid_setting_reason', 400, place, fund.id);
      const at = op.at.toISOString(), by = op.actor.personId, id = onlineKey(temple.id, fund.id);
      return guarded(op, place, fund.id, async tx => {
        await core.activeIn(tx, temple.id);
        const cur = await tx.get('fundOnline', id);
        if (!cur?.enabled) throw new FundRefusal('not_enabled_online', 409);
        if (resume) {
          if (!cur.suspended || cur.pending) throw new FundRefusal('not_suspended', 409);
          const pending = { enable: true, resume: true as const, proposedBy: by, proposedAt: at, reason, eo: { by, at, reason: 'Asked by the Executive Officer', own: true as const } };
          if (!await tx.update('fundOnline', id, { version: cur.version }, { pending, version: cur.version + 1, history: [...cur.history, { at, by, what: 'asked to start online giving again' }] })) throw new FundRefusal('concurrent_change', 409);
          await tx.append(event(op, 'allowed', place, fund.id, { fund: fund.id, resumeRequested: true, decisionReason: redactText(reason) }));
          return { fund: fund.id, status: 'suspended', next: 'district-commissioner' };
        }
        if (cur.suspended) throw new FundRefusal('already_suspended', 409);
        if (!await tx.update('fundOnline', id, { version: cur.version }, { suspended: { by, at, reason }, version: cur.version + 1, history: [...cur.history, { at, by, what: 'stopped online giving' }] })) throw new FundRefusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', place, fund.id, { fund: fund.id, suspended: true, dcNotified: true, decisionReason: redactText(reason) }));
        return { fund: fund.id, status: 'suspended' };
      });
    },
    // Waiting for the Executive Officer (My work) or for the District Commissioner of the temple's district.
    async waitingForEo(session: string) {
      const op = await operation(session, 'funds.online.read');
      const institution = op.actor.assignment?.institution;
      if (!institution || !seatsWith(op, institution, [fundDeciderRole]).length) return [];
      return (await store.find('fundOnline', { institution }, 500)).filter(o => o.pending && !o.pending.eo && o.pending.proposedBy !== op.actor.personId);
    },
    // Waiting for the District Commissioner: asks the Executive Officer has passed on, in the DC's district.
    async waitingForDc(session: string) {
      const op = await operation(session, 'funds.online.read');
      const a = op.actor.assignment;
      if (!a || !grantedPermissions(a).includes('registry.approve')) return [];
      const all = await store.find('fundOnline', a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}, 2000);
      return all.filter(o => o.pending?.eo && o.pending.proposedBy !== op.actor.personId);
    },
  };
}
export type FundOnlineService = ReturnType<typeof makeFundOnline>;
void uuidPattern;
