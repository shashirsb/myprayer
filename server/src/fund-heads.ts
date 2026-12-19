// Temple-managed funds (TF-1, Shashi 2026-12-19). A temple's funds were a fixed starter list (General, Annadana, Jeernoddhara, Goshala) in
// src/fund-policy.ts. Now the temple keeps its own list: the Hundi administrator proposes a new fund (name, what it is for, income account
// code), a new name, stopping a fund or using a stopped fund again, and the Executive Officer approves or sends it back. What the EO asks
// for himself is his own decision (same-person rule). Only funds in use are offered to staff (boxes, donations, online giving, endowments);
// a stopped fund keeps its income account so old receipts, counts, corrections and the journal stay sound, and records always keep the
// fund they were made with. The General fund can never be stopped. Fund names and account codes remain pilot values until the department
// confirms the fund heads and the chart of accounts (FC-1, FX-1).
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { FundRefusal, fundCore, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions, Operation } from './fund-core.ts';
import { financialYear } from './fund-policy.ts';
import type { FundPolicy } from './fund-policy.ts';
import { cachedHeads, loadHeads, withHeads } from './fund-heads-cache.ts';
export { cachedHeads, loadHeads, withHeads };
import type { FundHead, FundHeadRequest, FundHeadRequestType, FundStore } from './funds-store.ts';
import { placeSeatsFor } from './roles.ts';
import type { Assignment } from './roles.ts';

// The roles that may ask for a fund change, and the role that decides (TF-1).
export const fundProposerRoles = ['hundi-administrator', 'executive-officer'];
export const fundDeciderRole = 'executive-officer';
const readPermissions = ['finance.reconcile', 'adjustment.approve', 'temple.operations.read', 'audit.read'];
export const incomeCodePattern = /^[0-9A-Z-]{2,12}$/;

// Every fund the temple has had: starter funds (as renamed or stopped) and its own, in use or stopped.
export type FundRow = { id: string; name: string; purpose: string; kind: 'general' | 'designated'; incomeCode: string; state: 'active' | 'stopped'; origin: 'starter' | 'temple' };
const starterPurpose: Record<string, string> = { general: 'Everyday temple income', annadana: 'Free meals for devotees', jeernoddhara: 'Repairs and renovation', goshala: 'Care of the temple cows' };
export function fundRows(base: FundPolicy, heads: FundHead[]): FundRow[] {
  const byId = new Map(heads.map(h => [h.fundId, h]));
  return [
    ...base.funds.map(f => { const h = byId.get(f.id); return { id: f.id, name: h?.name ?? f.name, purpose: h?.purpose ?? starterPurpose[f.id] ?? '', kind: f.kind,
      incomeCode: base.ledger.fundIncome[f.id] ?? '', state: h?.state ?? 'active', origin: 'starter' as const }; }),
    ...heads.filter(h => h.origin === 'temple').map(h => ({ id: h.fundId, name: h.name, purpose: h.purpose, kind: h.kind, incomeCode: h.incomeCode, state: h.state, origin: 'temple' as const })),
  ];
}
// A fund id from its name (lower case, hyphens), unique among the temple's funds.
export function fundIdFor(name: string, taken: Set<string>) {
  const stem = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-fund$/, '').slice(0, 34) || 'fund';
  let id = stem.length < 2 ? stem + '-fund' : stem;
  for (let n = 2; taken.has(id); n++) id = stem + '-' + n;
  return id;
}
// The next free income account code after the highest numeric fund code (4100, 4110, ... step 10).
export function nextIncomeCode(policy: FundPolicy, used: string[]) {
  const all = new Set([...Object.values(policy.ledger.accounts), ...Object.values(policy.ledger.fundIncome), ...used]);
  const numeric = [...Object.values(policy.ledger.fundIncome), ...used].filter(c => /^\d+$/.test(c)).map(Number);
  let code = (numeric.length ? Math.max(...numeric) : 4100) + 10;
  while (all.has(String(code))) code += 10;
  return String(code);
}
const sameName = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');

export function makeFundHeads(store: FundStore, access: FundAccess, options: FundOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, ownTemple, guarded } = core;
  // The temple's open seats (OM-1: every job the person holds at this temple) with one of these roles.
  const seatsWith = (op: Operation, institution: string, roles: string[]) =>
    op.actor.assignment ? placeSeatsFor(op.actor.assignment).filter((x: Assignment) => x.institution === institution && roles.includes(x.role)) : [];
  const basePolicy = (institution: string) => core.basePolicy(institution);
  async function state(institution: string) {
    const heads = await loadHeads(store, institution);
    const base = basePolicy(institution);
    if (!base) return null;
    return { heads, base, rows: fundRows(base, heads), policy: withHeads(base, heads) };
  }

  // Validate a request against the funds as they are now; throws a refusal naming what to fix.
  function check(s: NonNullable<Awaited<ReturnType<typeof state>>>, type: FundHeadRequestType, body: { fund?: string; name?: string | null; purpose?: string | null; incomeCode?: string | null; reason?: string | null },
    pendingAdds: FundHeadRequest[], institution: string) {
    const rows = s.rows;
    if (type === 'add') {
      if (!body.name) throw new FundRefusal('fund_name_required', 400);
      if (!body.purpose) throw new FundRefusal('fund_purpose_required', 400);
      if (rows.some(r => sameName(r.name, body.name!)) || pendingAdds.some(r => sameName(r.name ?? '', body.name!))) throw new FundRefusal('fund_name_taken', 409);
      const code = body.incomeCode;
      if (!code || !incomeCodePattern.test(code)) throw new FundRefusal('invalid_income_code', 400);
      const used = [...Object.values(s.base.ledger.accounts), ...rows.map(r => r.incomeCode), ...pendingAdds.map(r => r.incomeCode ?? '')];
      if (used.includes(code)) throw new FundRefusal('income_code_taken', 409);
      const fundId = fundIdFor(body.name, new Set([...rows.map(r => r.id), ...pendingAdds.map(r => r.fundId)]));
      return { fundId, fundName: body.name };
    }
    const row = rows.find(r => r.id === body.fund);
    if (!row) throw new FundRefusal('fund_not_found', 404);
    if (type === 'rename') {
      if (!body.name) throw new FundRefusal('fund_name_required', 400);
      if (rows.some(r => r.id !== row.id && sameName(r.name, body.name!)) || pendingAdds.some(r => sameName(r.name ?? '', body.name!))) throw new FundRefusal('fund_name_taken', 409);
      if (sameName(row.name, body.name)) throw new FundRefusal('fund_name_unchanged', 400);
    }
    if (type === 'stop') {
      if (row.kind === 'general') throw new FundRefusal('general_fund_cannot_stop', 409);
      if (row.state !== 'active') throw new FundRefusal('fund_already_stopped', 409);
      if (!body.reason) throw new FundRefusal('reason_required', 400);
    }
    if (type === 'restart' && row.state !== 'stopped') throw new FundRefusal('fund_in_use', 409);
    void institution;
    return { fundId: row.id, fundName: row.name };
  }

  // Apply an approved request to the temple's funds (inside the transaction that approves it).
  async function apply(tx: Parameters<Parameters<FundStore['transact']>[0]>[0], s: NonNullable<Awaited<ReturnType<typeof state>>>, r: FundHeadRequest, by: string, at: string) {
    if (r.type === 'stop') {
      const boxes = (await tx.find('boxes', { institution: r.institution, status: 'active' })).filter(b => b.fund.id === r.fundId);
      if (boxes.length) throw new FundRefusal('fund_has_boxes', 409, { boxes: boxes.length });
    }
    const id = r.institution + ':' + r.fundId;
    const current = await tx.get('fundHeads', id);
    const row = s.rows.find(x => x.id === r.fundId);
    const what = r.type === 'add' ? 'added' : r.type === 'rename' ? `renamed from ${row?.name ?? ''} to ${r.name}` : r.type === 'stop' ? 'stopped' : 'in use again';
    const entry = { at, by, what, request: r.id };
    if (!current) {
      const head: FundHead = { id, institution: r.institution, ...(r.jurisdiction ? { jurisdiction: r.jurisdiction } : {}), fundId: r.fundId,
        name: r.type === 'add' || r.type === 'rename' ? r.name! : row!.name, purpose: r.type === 'add' ? r.purpose! : row?.purpose ?? '',
        incomeCode: r.type === 'add' ? r.incomeCode! : row!.incomeCode, kind: row?.kind ?? 'designated', state: r.type === 'stop' ? 'stopped' : 'active',
        origin: r.type === 'add' ? 'temple' : 'starter', version: 1, createdBy: by, createdAt: at, history: [entry], ...(r.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('fundHeads', head) === 'duplicate') throw new FundRefusal('income_code_taken', 409);
      return head;
    }
    const set: Partial<FundHead> = { version: current.version + 1, history: [...current.history, entry],
      ...(r.type === 'rename' ? { name: r.name! } : r.type === 'stop' ? { state: 'stopped' as const } : r.type === 'restart' ? { state: 'active' as const } : {}) };
    if (!await tx.update('fundHeads', id, { version: current.version }, set)) throw new FundRefusal('concurrent_change', 409);
    return { ...current, ...set } as FundHead;
  }
  const after = async (institution: string, result: unknown) => { await loadHeads(store, institution); return result; };

  return {
    // The Funds page: every fund with its income account, boxes, this year's money and state; the requests waiting; what this person may do.
    async view(session: string) {
      const op = await operation(session, 'funds.heads.read');
      const { temple } = await ownTemple(op, readPermissions, true);
      const s = await state(temple.id);
      if (!s) return refuse(op, 'fund_policy_invalid', 409, { id: temple.id, jurisdiction: temple.jurisdiction }, temple.id);
      const fyStart = (() => { const m = s.base.taxCertificate.financialYearStartMonth, now = op.at; const y = now.getUTCMonth() + 1 >= m ? now.getUTCFullYear() : now.getUTCFullYear() - 1; return `${y}-${String(m).padStart(2, '0')}-01`; })();
      const boxes = await store.find('boxes', { institution: temple.id }, 5000);
      const donations = await store.find('donations', { institution: temple.id, businessDay: { $gte: fyStart, $lte: '9999-12-31' } }, 50_000);
      const openings = await store.find('openings', { institution: temple.id, openedAt: { $gte: fyStart, $lte: '9999-12-31T23:59:59Z' } }, 50_000);
      const money = new Map<string, number>();
      for (const d of donations) if (d.status !== 'voided') money.set(d.fund.id, (money.get(d.fund.id) ?? 0) + d.amountMinor);
      for (const o of openings) if (o.count && ['finalized', 'remitted'].includes(o.status)) money.set(o.fund.id, (money.get(o.fund.id) ?? 0) + o.count.totalMinor);
      const requests = (await store.find('fundHeadRequests', { institution: temple.id }, 2000)).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      const proposer = seatsWith(op, temple.id, fundProposerRoles).length > 0, decider = seatsWith(op, temple.id, [fundDeciderRole]).length > 0;
      const pendingAdds = requests.filter(r => r.status === 'pending' && r.type === 'add');
      return {
        temple: { id: temple.id, name: temple.name, jurisdiction: temple.jurisdiction }, personId: op.actor.personId, financialYear: financialYear(fyStart, s.base.taxCertificate.financialYearStartMonth),
        funds: s.rows.map(r => ({ ...r, boxes: boxes.filter(b => b.status === 'active' && b.fund.id === r.id).length, yearMinor: money.get(r.id) ?? 0,
          pending: requests.find(q => q.status === 'pending' && q.fundId === r.id) ?? null })),
        pendingAdds, requests: requests.slice(0, 50), suggestedCode: nextIncomeCode(s.policy, pendingAdds.map(r => r.incomeCode ?? '')),
        policyVersion: s.policy.version, can: { propose: proposer, decide: decider },
      };
    },

    // Ask for a change: add, rename, stop or restart. The EO's own request is his decision at once.
    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.heads.propose');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const seats = seatsWith(op, temple.id, fundProposerRoles);
      if (!seats.length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const type = (['add', 'rename', 'stop', 'restart'] as const).find(t => t === body.type);
      if (!type) return refuse(op, 'invalid_request_type', 400, place, temple.id);
      const fields = { fund: typeof body.fund === 'string' ? body.fund : undefined, name: text(body.name, 3, 60), purpose: text(body.purpose, 3, 160),
        incomeCode: typeof body.incomeCode === 'string' ? body.incomeCode.trim().toUpperCase() : null, reason: text(body.reason, 5, 300) };
      const eo = seats.find(x => x.role === fundDeciderRole);
      const at = op.at.toISOString(), by = op.actor.personId;
      const s0 = await state(temple.id);
      if (!s0) return refuse(op, 'fund_policy_invalid', 409, place, temple.id);
      return guarded(op, place, temple.id, async tx => {
        const s = (await state(temple.id))!;
        const pendingAdds = (await tx.find('fundHeadRequests', { institution: temple.id, status: 'pending' })).filter(r => r.type === 'add');
        const { fundId, fundName } = check(s, type, fields, pendingAdds, temple.id);
        const request: FundHeadRequest = { id: randomUUID(), institution: temple.id, ...(temple.jurisdiction ? { jurisdiction: temple.jurisdiction } : {}), type, fundId, fundName,
          ...(type === 'add' || type === 'rename' ? { name: fields.name! } : {}), ...(type === 'add' ? { purpose: fields.purpose!, incomeCode: fields.incomeCode! } : {}),
          ...(fields.reason ? { reason: fields.reason } : {}), status: eo ? 'approved' : 'pending', ...(eo ? {} : { pending: true as const }),
          requestedBy: by, requestedRole: (eo ?? seats[0]).role, requestedAt: at,
          ...(eo ? { decidedBy: by, decidedAt: at, decisionNote: 'Asked by the Executive Officer', eoOwn: true as const } : {}), ...(op.actor.synthetic ? { synthetic: true } : {}) };
        if (await tx.insert('fundHeadRequests', request) === 'duplicate') throw new FundRefusal('fund_change_already_pending', 409);
        if (eo) {
          await apply(tx, s, request, by, at);
          const merged = withHeads(s.base, [...s.heads.filter(h => h.fundId !== fundId), ...(await tx.find('fundHeads', { institution: temple.id })).filter(h => h.fundId === fundId)]);
          if (!merged.funds.length || !merged.funds.some(f => f.kind === 'general')) throw new FundRefusal('fund_policy_invalid', 409);
        }
        await tx.append(event(op, 'allowed', place, request.id, { type, fund: fundId, status: request.status, ...(request.incomeCode ? { incomeCode: request.incomeCode } : {}),
          ...(fields.reason ? { reason: redactText(fields.reason) } : {}) }));
        return request;
      }).then(r => after(temple.id, r)) as Promise<FundHeadRequest>;
    },

    // The EO approves or sends back a request; never one he asked for (that was decided when it was asked).
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.heads.decide');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      if (!seatsWith(op, temple.id, [fundDeciderRole]).length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const id = typeof body.request === 'string' && uuidPattern.test(body.request) ? body.request : '';
      const outcome = body.outcome === 'approve' || body.outcome === 'send_back' ? body.outcome : null;
      const note = text(body.note, 3, 300);
      if (!outcome) return refuse(op, 'invalid_outcome', 400, place, id || temple.id);
      if (outcome === 'send_back' && !note) return refuse(op, 'reason_required', 400, place, id || temple.id);
      const at = op.at.toISOString(), by = op.actor.personId;
      return guarded(op, place, id || temple.id, async tx => {
        const r = id ? await tx.get('fundHeadRequests', id) : null;
        if (!r || r.institution !== temple.id) throw new FundRefusal('request_not_found', 404);
        if (r.status !== 'pending') throw new FundRefusal('request_not_pending', 409);
        if (r.requestedBy === by) throw new FundRefusal('self_review_refused', 403);
        const s = (await state(temple.id))!;
        if (outcome === 'approve') {
          // Check again: the funds may have changed since it was asked.
          const others = (await tx.find('fundHeadRequests', { institution: temple.id, status: 'pending' })).filter(x => x.type === 'add' && x.id !== r.id);
          if (r.type === 'add') check(s, 'add', { name: r.name, purpose: r.purpose, incomeCode: r.incomeCode }, others, temple.id);
          else check(s, r.type, { fund: r.fundId, name: r.name, reason: r.reason ?? 'Asked earlier' }, others, temple.id);
          await apply(tx, s, r, by, at);
        }
        const set = { status: outcome === 'approve' ? 'approved' as const : 'returned' as const, decidedBy: by, decidedAt: at, decisionNote: note ?? 'Approved' };
        if (!await tx.update('fundHeadRequests', r.id, { status: 'pending' }, set, ['pending'])) throw new FundRefusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', place, r.id, { type: r.type, fund: r.fundId, outcome, ...(note ? { note: redactText(note) } : {}) }));
        return { ...r, ...set, pending: undefined };
      }).then(r => after(temple.id, r)) as Promise<FundHeadRequest>;
    },

    // The person who asked takes the request back while it waits.
    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.heads.withdraw');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const id = typeof body.request === 'string' && uuidPattern.test(body.request) ? body.request : '';
      return guarded(op, place, id || temple.id, async tx => {
        const r = id ? await tx.get('fundHeadRequests', id) : null;
        if (!r || r.institution !== temple.id) throw new FundRefusal('request_not_found', 404);
        if (r.requestedBy !== op.actor.personId) throw new FundRefusal('not_requester', 403);
        if (r.status !== 'pending') throw new FundRefusal('request_not_pending', 409);
        const set = { status: 'withdrawn' as const, decidedBy: op.actor.personId, decidedAt: op.at.toISOString() };
        if (!await tx.update('fundHeadRequests', r.id, { status: 'pending' }, set, ['pending'])) throw new FundRefusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', place, r.id, { type: r.type, fund: r.fundId }));
        return { ...r, ...set };
      });
    },

    // Requests waiting for this person (the EO's My work list).
    async waiting(session: string) {
      const op = await operation(session, 'funds.heads.read');
      const institution = op.actor.assignment?.institution;
      if (!institution || !seatsWith(op, institution, [fundDeciderRole]).length) return [];
      return (await store.find('fundHeadRequests', { institution, status: 'pending' }, 200)).filter(r => r.requestedBy !== op.actor.personId);
    },
  };
}
export type FundHeads = ReturnType<typeof makeFundHeads>;
