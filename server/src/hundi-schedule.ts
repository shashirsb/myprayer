// Hundi opening schedule and the temple's banking deadline (Red Team Phase 4 round 2, ChatGPT GO 2026-12-24). Each box may have its own approved schedule:
// an opening interval in days, a first date, and the role responsible. The Hundi administrator proposes with a reason, the Executive Officer approves or sends back
// (an EO's own proposal is approved at once and marked). A pending proposal never changes the schedule in force; an approved change made while a box is
// overdue keeps the old due date until the box is actually opened, so overdue history is not lost. The schedule never opens a box: it says when an opening is
// expected, and the status (on schedule, due, overdue, opening in progress) is worked out in Indian Standard Time. The same two-step line sets the temple's banking
// deadline (same day, or a number of hours; pilot 72 hours until the department decides). Default: no schedule, 72 hours.
import { redactText } from './evidence.ts';
import { FundRefusal, fundCore, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions } from './fund-core.ts';
import { fundDeciderRole, fundProposerRoles } from './fund-heads.ts';
import type { FundSetting, FundSettingValue, FundStore, HundiBox, HundiOpening } from './funds-store.ts';
import { placeSeatsFor } from './roles.ts';
import type { Assignment } from './roles.ts';

export const scheduleRoles = ['hundi-counter', 'hundi-administrator', 'asset-custodian', 'accountant'] as const;
export const defaultBankingHours = 72;
const readPermissions = ['donation.receipt.issue', 'finance.reconcile', 'adjustment.approve', 'temple.operations.read', 'hundi.count.record'];
export const scheduleKey = (boxId: string) => 'box:' + boxId;
export const bankingKey = (institution: string) => 'bank:' + institution;
const day = 86_400_000;
export const istDate = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * day).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / day);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export type ScheduleState = 'not_scheduled' | 'on_schedule' | 'due' | 'overdue' | 'in_progress';
export type ScheduleStatus = { state: ScheduleState; nextDue?: string; days?: number; lastOpened?: string };
// Where one box stands against its approved schedule today (pure; the alert sweep and the pages both use it).
export function scheduleStatus(setting: FundSetting | null | undefined, box: Pick<HundiBox, 'openOpeningId'>, openings: Pick<HundiOpening, 'openedAt'>[], now: Date): ScheduleStatus {
  const v = setting?.current;
  const lastAt = openings.length ? openings.map(o => o.openedAt).sort().at(-1)! : undefined;
  const lastOpened = lastAt ? istDate(new Date(lastAt)) : undefined;
  if (!v?.enabled || !v.intervalDays || !v.firstDue) return { state: 'not_scheduled', ...(lastOpened ? { lastOpened } : {}) };
  if (box.openOpeningId) return { state: 'in_progress', ...(lastOpened ? { lastOpened } : {}) };
  const sinceDay = setting!.since ? istDate(new Date(setting!.since)) : v.firstDue;
  const opened = lastOpened && lastOpened >= sinceDay ? lastOpened : undefined;
  const carry = setting!.carryDue && !opened ? setting!.carryDue : undefined;
  const nextDue = carry ?? (opened ? addDays(opened, v.intervalDays) : v.firstDue);
  const diff = daysBetween(istDate(now), nextDue);
  return { state: diff > 0 ? 'on_schedule' : diff === 0 ? 'due' : 'overdue', nextDue, days: Math.abs(diff), ...(lastOpened ? { lastOpened } : {}) };
}
export const scheduleWords = (s: ScheduleStatus) => s.state === 'not_scheduled' ? 'No approved opening schedule' : s.state === 'in_progress' ? 'Opening in progress'
  : s.state === 'on_schedule' ? `Next opening in ${s.days} day${s.days === 1 ? '' : 's'} (${s.nextDue})` : s.state === 'due' ? `Due today (${s.nextDue})` : `${s.days} day${s.days === 1 ? '' : 's'} overdue (due ${s.nextDue})`;
// Hours after which a banked-by deadline counts as missed for one receipt or count (pure; the alert sweep uses it).
export function bankingOverdue(setting: FundSetting | null | undefined, since: string, now: Date): boolean {
  const v = setting?.current;
  if (v?.sameDay) return istDate(new Date(since)) < istDate(now);
  return now.getTime() - Date.parse(since) >= (v?.hours ?? defaultBankingHours) * 3_600_000;
}

export function makeHundiSchedule(store: FundStore, access: FundAccess, options: FundOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, ownTemple, guarded } = core;
  const seatsWith = (op: Awaited<ReturnType<typeof operation>>, institution: string, roles: string[]) =>
    op.actor.assignment ? placeSeatsFor(op.actor.assignment).filter((x: Assignment) => x.institution === institution && roles.includes(x.role)) : [];
  const parse = (scope: string, body: Record<string, unknown>, nowDay: string): FundSettingValue | string => {
    if (scope === 'banking') {
      const sameDay = body.sameDay === true || body.sameDay === 'yes' || body.sameDay === 'true';
      const hours = Number(body.hours);
      if (!sameDay && !(Number.isInteger(hours) && hours >= 24 && hours <= 720)) return 'invalid_banking_hours';
      return { sameDay, hours: sameDay ? 24 : hours };
    }
    const enabled = body.enabled === true || body.enabled === 'yes' || body.enabled === 'true';
    if (!enabled) return { enabled: false };
    const intervalDays = Number(body.intervalDays);
    if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 365) return 'invalid_interval';
    const firstDue = typeof body.firstDue === 'string' && datePattern.test(body.firstDue) && !Number.isNaN(Date.parse(body.firstDue)) ? body.firstDue : null;
    if (!firstDue) return 'invalid_first_date';
    if (firstDue < nowDay) return 'first_date_in_past';
    const custodianRole = typeof body.custodianRole === 'string' && (scheduleRoles as readonly string[]).includes(body.custodianRole) ? body.custodianRole : null;
    if (!custodianRole) return 'invalid_custodian_role';
    return { enabled: true, intervalDays, firstDue, custodianRole };
  };
  const same = (a?: FundSettingValue, b?: FundSettingValue) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

  return {
    // The temple's banking setting (for the alert sweep and pages).
    async banking(institution: string) { return store.get('fundSettings', bankingKey(institution)); },
    async schedules(institution: string) { return store.find('fundSettings', { institution, scope: 'hundi_schedule' }, 500); },
    // One box's status now (the opening form asks this to require a reason for an early opening).
    async statusOf(box: HundiBox, now: Date) {
      const [setting, openings] = await Promise.all([store.get('fundSettings', scheduleKey(box.id)), store.find('openings', { boxId: box.id }, 500)]);
      return { setting, status: scheduleStatus(setting, box, openings, now) };
    },

    async view(session: string) {
      const op = await operation(session, 'hundi.schedule.read');
      const { temple } = await ownTemple(op, readPermissions, true);
      const [boxes, openings, settings, banking] = await Promise.all([store.find('boxes', { institution: temple.id }, 500), store.find('openings', { institution: temple.id }, 5000),
        store.find('fundSettings', { institution: temple.id, scope: 'hundi_schedule' }, 500), store.get('fundSettings', bankingKey(temple.id))]);
      const now = core.clock();
      const rows = boxes.filter(b => b.status === 'active').sort((a, b) => a.code.localeCompare(b.code)).map(b => {
        const setting = settings.find(s => s.boxId === b.id) ?? null;
        return { box: { id: b.id, code: b.code, location: b.location }, setting, status: scheduleStatus(setting, b, openings.filter(o => o.boxId === b.id), now) };
      });
      return { temple: { id: temple.id, name: temple.name }, personId: op.actor.personId, today: istDate(now), rows, banking,
        can: { propose: seatsWith(op, temple.id, fundProposerRoles).length > 0, eo: seatsWith(op, temple.id, [fundDeciderRole]).length > 0 } };
    },

    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.schedule.propose');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const seats = seatsWith(op, temple.id, fundProposerRoles);
      if (!seats.length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const scope = body.scope === 'banking' ? 'banking' as const : body.scope === 'hundi_schedule' ? 'hundi_schedule' as const : null;
      if (!scope) return refuse(op, 'invalid_scope', 400, place, temple.id);
      const box = scope === 'hundi_schedule' ? (typeof body.box === 'string' && uuidPattern.test(body.box) ? await store.get('boxes', body.box) : null) : null;
      if (scope === 'hundi_schedule' && (!box || box.institution !== temple.id)) return refuse(op, 'box_not_found', 404, place, temple.id);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'invalid_setting_reason', 400, place, temple.id);
      const value = parse(scope, body, istDate(op.at));
      if (typeof value === 'string') return refuse(op, value, 400, place, temple.id, { field: value });
      const id = scope === 'banking' ? bankingKey(temple.id) : scheduleKey(box!.id);
      const eo = seats.find(s => s.role === fundDeciderRole);
      // The Executive Officer's own change is approved at once only after an explicit, recorded confirmation (the sole-officer rule); without it nothing is changed.
      if (eo && !['yes', 'true', true].includes(body.confirmOwn as never)) return refuse(op, 'eo_confirmation_required', 400, place, temple.id);
      const at = op.at.toISOString(), by = op.actor.personId;
      return guarded(op, place, id, async tx => {
        await core.activeIn(tx, temple.id);
        const cur = await tx.get('fundSettings', id);
        if (cur?.pending) throw new FundRefusal('setting_change_pending', 409);
        if (same(cur?.current, value)) throw new FundRefusal('setting_unchanged', 409);
        const what = scope === 'banking' ? 'proposed a banking deadline' : `proposed an opening schedule for box ${box!.code}`;
        const entry = { at, by, what: what + (eo ? ' (Executive Officer confirmed this as their own change and approved it at once)' : ''), reason: redactText(reason), value };
        const pending = { value, proposedBy: by, proposedAt: at, reason, ...(eo ? { own: true as const } : {}) };
        let doc: FundSetting;
        if (!cur) {
          doc = { id, institution: temple.id, ...(temple.jurisdiction ? { jurisdiction: temple.jurisdiction } : {}), scope, ...(box ? { boxId: box.id, boxCode: box.code } : {}), version: 1, history: [entry], ...(op.actor.synthetic ? { synthetic: true } : {}) };
          if (!eo) doc.pending = pending;
          if (await tx.insert('fundSettings', doc) === 'duplicate') throw new FundRefusal('setting_change_pending', 409);
        } else {
          doc = cur;
          if (!eo && !await tx.update('fundSettings', id, { version: cur.version }, { pending, version: cur.version + 1, history: [...cur.history, entry] })) throw new FundRefusal('concurrent_change', 409);
        }
        if (eo) await applyValue(tx, id, doc, value, at, by, reason, true);
        await tx.append(event(op, 'allowed', place, id, { scope, ...(box ? { box: box.code } : {}), decisionReason: redactText(reason), approvedAtOnce: !!eo, ...(eo ? { soleOfficerConfirmed: true } : {}), value: JSON.stringify(value) }));
        return { id, scope, status: eo ? 'approved' : 'waiting_for_executive_officer' };
      });
    },

    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.schedule.decide');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      if (!seatsWith(op, temple.id, [fundDeciderRole]).length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const id = typeof body.id === 'string' && /^(box|bank):[a-z0-9:-]{3,80}$/.test(body.id) ? body.id : '';
      const found = id ? await store.get('fundSettings', id) : null;
      if (!found || found.institution !== temple.id) return refuse(op, 'setting_not_found', 404, place, temple.id);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, 'invalid_approval_reason', 400, place, id);
      if (!found.pending) return refuse(op, 'no_setting_change_pending', 409, place, id);
      if (found.pending.proposedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, id);
      const at = op.at.toISOString(), by = op.actor.personId;
      return guarded(op, place, id, async tx => {
        await core.activeIn(tx, temple.id);
        const cur = await tx.get('fundSettings', id);
        if (!cur?.pending || cur.version !== found.version) throw new FundRefusal('concurrent_change', 409);
        if (decision === 'reject') {
          if (!await tx.update('fundSettings', id, { version: cur.version }, { version: cur.version + 1, history: [...cur.history, { at, by, what: 'Executive Officer sent the proposal back', reason: redactText(reason), value: cur.pending.value }] }, ['pending'])) throw new FundRefusal('concurrent_change', 409);
        } else await applyValue(tx, id, cur, cur.pending.value, at, by, reason, false);
        await tx.append(event(op, 'allowed', place, id, { scope: cur.scope, decision, proposedBy: cur.pending.proposedBy, decisionReason: redactText(reason) }));
        return { id, decision };
      });
    },

    // Waiting for the Executive Officer (My work and the dashboards).
    async waitingForEo(session: string) {
      const op = await operation(session, 'hundi.schedule.read');
      const institution = op.actor.assignment?.institution;
      if (!institution || !seatsWith(op, institution, [fundDeciderRole]).length) return [];
      return (await store.find('fundSettings', { institution }, 500)).filter(s => s.pending && s.pending.proposedBy !== op.actor.personId);
    },
  };

  // The value takes effect now. While a box is overdue the old due date stays until the box is actually opened (the overdue record is not lost).
  async function applyValue(tx: import('./funds-store.ts').FundTx, id: string, cur: FundSetting, value: FundSettingValue, at: string, by: string, reason: string, own: boolean) {
    let carry: string | undefined;
    if (cur.scope === 'hundi_schedule' && cur.boxId && cur.current?.enabled) {
      const box = await tx.get('boxes', cur.boxId);
      const openings = await store.find('openings', { boxId: cur.boxId }, 500);
      const st = box ? scheduleStatus(cur, box, openings, new Date(at)) : null;
      if (st?.state === 'overdue' && st.nextDue) carry = st.nextDue;
    }
    const entry = { at, by, what: (own ? 'Executive Officer set it' : 'Executive Officer approved it') + (carry ? `; box stays overdue from ${carry} until it is opened` : ''), reason: redactText(reason), value };
    const set: Partial<FundSetting> = { current: value, since: at, version: cur.version + 1, history: [...cur.history, entry], ...(carry ? { carryDue: carry } : {}) };
    const unset = ['pending', ...(carry ? [] : ['carryDue'])];
    if (!await tx.update('fundSettings', id, { version: cur.version }, set, unset)) throw new FundRefusal('concurrent_change', 409);
  }
}
export type HundiScheduleService = ReturnType<typeof makeHundiSchedule>;
