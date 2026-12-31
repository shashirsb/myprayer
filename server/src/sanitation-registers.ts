// Phase 10 (Red Team): lightweight registers kept next to the cleaning rounds. No thresholds are invented: the department's standards are recorded by the people who
// test and inspect, the system keeps the record, the restriction and the history.
//   waste   a waste stream handed over (wet, dry, sanitary, garden, e-waste, construction, hazardous, biomedical). Hazardous and biomedical streams need the licensed
//           collector's name and a manifest reference; nothing is invented about quantities or limits.
//   water   a drinking-water test at a water point. A failed test RESTRICTS that area (supervisors and the Executive Officer are told); only a later passing test
//           recorded by a different person releases it, with the failed test kept in the history.
//   pest    a pest-control entry for an area: opened, treated, resolved by a supervisor who did not open it, reopened with a reason; the history is never overwritten.
//   hazard  a hazard report. Manual entry into a septic tank, sewer, drain or other confined space is never assigned to cleaning staff: while such a hazard is open
//           for an area no round can be scheduled or assigned there (`hazardous_manual_cleaning_refused`); the Executive Officer is told at once and only the
//           Executive Officer can close it, naming the mechanised method or licensed contractor that will do the work.
// Own temple only; request keys make retries idempotent; every allowed and refused action writes an evidence event.
import { randomUUID } from 'node:crypto';
import { redactNote, redactText } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, SanitationRecord } from './hospitality-store.ts';
import { entry, fingerprint } from './sanitation-ops-util.ts';
import { sanitationPolicy } from './sanitation-policy.ts';
import type { makeSanitation } from './sanitation.ts';
import { istDay } from './settlement.ts';

type Ctx = ReturnType<typeof makeSanitation>['ctx'];
const P = sanitationPolicy.permissions;
export const wasteStreams: [string, string][] = [['wet', 'Wet or biodegradable'], ['dry', 'Dry or recyclable'], ['sanitary', 'Sanitary'], ['garden', 'Garden and flowers'], ['e-waste', 'Electronic'],
  ['construction', 'Construction and demolition'], ['hazardous', 'Hazardous'], ['biomedical', 'Biomedical']];
const licensedStreams = ['hazardous', 'biomedical', 'e-waste'];
export const pestKinds: [string, string][] = [['rodent', 'Rodents'], ['insects', 'Insects'], ['mosquito', 'Mosquitoes'], ['stray-animals', 'Stray animals'], ['birds', 'Birds'], ['other', 'Other']];
export const hazardKinds: [string, string, boolean][] = [['septic-tank', 'Septic tank or soak pit', true], ['sewer', 'Sewer or manhole', true], ['drain', 'Blocked drain needing entry', true], ['confined-space', 'Other confined space', true],
  ['chemical', 'Chemical spill or fumes', false], ['biomedical', 'Biomedical or sharp waste', false], ['electrical', 'Electrical hazard', false], ['structural', 'Structural hazard', false]];
const closeMethods = [['mechanised', 'Mechanised cleaning'], ['licensed-contractor', 'Licensed contractor'], ['hazard-removed', 'Hazard removed']];
export const manualEntryKinds = hazardKinds.filter(k => k[2]).map(k => k[0]);

// Used by scheduling and assignment: an open manual-entry hazard at an area refuses every round there.
export async function hazardBlock(reader: { find: HospitalityTx['find'] }, institution: string, areaId: string) {
  const open = (await reader.find('sanitationRecords', { institution, areaId, kind: 'hazard' })).filter(r => r.status === 'open' && manualEntryKinds.includes(String(r.detail.hazard)));
  if (open.length) throw new Refusal('hazardous_manual_cleaning_refused', 409, { hazard: open[0]!.number });
}

export function makeSanitationRegisters(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, ctx: Ctx) {
  const core = ctx.core;
  const { operation, event, refuse, guarded, placeOf, synthetic, activeIn } = core;
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  void access; void options;

  async function areaOf(institution: string, id: unknown) {
    const a = typeof id === 'string' && uuidPattern.test(id) ? await store.get('sanitationAreas', id) : null;
    return a && a.institution === institution ? a : null;
  }
  async function recordOf(institution: string, id: unknown, kind: SanitationRecord['kind']) {
    const r = typeof id === 'string' && uuidPattern.test(id) ? await store.get('sanitationRecords', id) : null;
    return r && r.institution === institution && r.kind === kind ? r : null;
  }
  const alerts = async (tx: HospitalityTx, s: Awaited<ReturnType<typeof ctx.gate>>['settings'], temple: Awaited<ReturnType<typeof ctx.myTemple>>['temple'], at: Date, rec: SanitationRecord, kind: string, title: string, body: string, toOfficer: boolean) => {
    const people = await ctx.people(temple, at);
    const officers = toOfficer ? await ctx.holdersOf(temple, at, [P.escalateTo]) : [];
    return ctx.notify(tx, s, rec, kind, [...people.supervisors, ...(Array.isArray(officers) ? officers : [])], rec.id, { subject: rec, title, body });
  };

  // One entry point for the four "open a record" actions; `build` validates the kind-specific fields.
  async function open(session: string, body: Record<string, unknown>, kind: SanitationRecord['kind'], permission: string, build: (b: Record<string, unknown>) => { detail: Record<string, string | number | boolean>; status: SanitationRecord['status'] } | string,
    after?: (tx: HospitalityTx, rec: SanitationRecord, ctx2: { s: Awaited<ReturnType<typeof ctx.gate>>['settings']; temple: Awaited<ReturnType<typeof ctx.myTemple>>['temple']; at: Date }) => Promise<void>) {
    const op = await operation(session, `sanitation.${kind}.record`);
    const { temple, place } = await ctx.myTemple(op);
    await ctx.require(op, [permission], place, temple.id);
    const s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = keyOf(body);
    if (!requestKey) return refuse(op, 'request_key_required', 400, place, temple.id, { field: 'request_key_required' });
    const area = await areaOf(temple.id, body.area);
    if (!area) return refuse(op, 'area_not_found', 404, place, temple.id, { field: 'area' });
    const built = build(body);
    if (typeof built === 'string') return refuse(op, built, 400, place, area.id, { field: built });
    const print = fingerprint({ kind, area: area.id, detail: built.detail });
    return guarded(op, place, area.id, async tx => {
      await activeIn(tx, temple.id, 'sanitation');
      const [existing] = await tx.find('sanitationRecords', { institution: temple.id, requestKey });
      if (existing) {
        if (existing.fingerprint !== print || existing.by !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
        return { record: existing, replayed: true };
      }
      const at = op.at.toISOString(), { seq, number } = await ctx.numberFor(tx, temple.id, 'SRG');
      const rec: SanitationRecord = { id: randomUUID(), institution: temple.id, ...(temple.jurisdiction ? { jurisdiction: temple.jurisdiction } : {}), number, seq, requestKey, fingerprint: print, kind,
        areaId: area.id, areaCode: area.code, areaName: area.name, day: istDay(op.at), status: built.status, detail: built.detail, reopens: 0, by: op.actor.personId, at, version: 1,
        history: [entry(op.actor.personId, at, 'recorded', built.detail)], ...synthetic(op) };
      if (await tx.insert('sanitationRecords', rec) === 'duplicate') throw new Retry();
      if (after) await after(tx, rec, { s, temple, at: op.at });
      await tx.append(event(op, 'allowed', place, rec.id, { number, kind, area: area.code, status: rec.status, ...Object.fromEntries(Object.entries(built.detail).filter(([k]) => k !== 'note' && k !== 'treatment').map(([k, v]) => [k, typeof v === 'string' ? redactText(v) : v])) }));
      return { record: rec, replayed: false };
    });
  }
  const choice = (v: unknown, list: readonly (readonly string[])[]) => typeof v === 'string' && list.some(x => x[0] === v) ? v : null;

  // Move a record through its life; `rule` checks the state and who may act, `next` gives the new state.
  async function move(session: string, body: Record<string, unknown>, kind: SanitationRecord['kind'], action: string, permissions: string[],
    rule: (rec: SanitationRecord, by: string, b: Record<string, unknown>) => { status: SanitationRecord['status']; detail?: Record<string, string | number | boolean>; reopen?: boolean } | string,
    tell?: (tx: HospitalityTx, rec: SanitationRecord, c: { s: Awaited<ReturnType<typeof ctx.gate>>['settings']; temple: Awaited<ReturnType<typeof ctx.myTemple>>['temple']; at: Date }) => Promise<void>) {
    const op = await operation(session, `sanitation.${kind}.${action}`);
    const { temple, place } = await ctx.myTemple(op);
    await ctx.require(op, permissions, place, temple.id);
    const s = (await ctx.gate(op, temple, place)).settings;
    const rec0 = await recordOf(temple.id, body.record, kind);
    if (!rec0) return refuse(op, 'record_not_found', 404, place, temple.id);
    return guarded(op, place, rec0.id, async tx => {
      const rec = (await tx.get('sanitationRecords', rec0.id))!;
      const next = rule(rec, op.actor.personId, body);
      if (typeof next === 'string') throw new Refusal(next, next.endsWith('_refused') ? 403 : 409, { number: rec.number, status: rec.status });
      const at = op.at.toISOString();
      const set = { status: next.status, version: rec.version + 1, reopens: rec.reopens + (next.reopen ? 1 : 0), detail: { ...rec.detail, ...(next.detail ?? {}) },
        history: [...rec.history, entry(op.actor.personId, at, action, { ...(next.detail ?? {}), status: next.status })] };
      if (!await tx.update('sanitationRecords', rec.id, { version: rec.version }, set)) throw new Retry();
      const done = { ...rec, ...set };
      if (tell) await tell(tx, done, { s, temple, at: op.at });
      await tx.append(event(op, 'allowed', place, rec.id, { number: rec.number, kind, action, status: next.status }));
      return { record: done };
    });
  }

  return {
    // ---- Waste streams (attendants and supervisors). ----
    waste: (session: string, body: Record<string, unknown>) => open(session, body, 'waste', 'sanitation.waste.record', b => {
      const stream = choice(b.stream, wasteStreams), qty = typeof b.quantityKg === 'number' ? b.quantityKg : typeof b.quantityKg === 'string' && /^\d{1,5}(\.\d)?$/.test(b.quantityKg) ? Number(b.quantityKg) : NaN;
      const collector = b.collector === undefined || b.collector === '' ? undefined : text(b.collector, 3, 80), manifest = b.manifest === undefined || b.manifest === '' ? undefined : text(b.manifest, 3, 40);
      const note = b.note === undefined || b.note === '' ? undefined : text(b.note, 3, 200);
      if (!stream) return 'invalid_stream';
      if (!Number.isFinite(qty) || qty <= 0 || qty > 20000) return 'invalid_quantity';
      if (collector === null || manifest === null || note === null) return 'invalid_note';
      if (licensedStreams.includes(stream) && (!collector || !manifest)) return 'licensed_collector_required';
      return { status: 'recorded', detail: { stream, quantityKg: qty, ...(collector ? { collector: redactNote(collector, 80) } : {}), ...(manifest ? { manifest } : {}), ...(note ? { note: redactNote(note, 200) } : {}) } };
    }),

    // ---- Water quality: a failed test restricts the water point; a different person's passing retest releases it. ----
    water: (session: string, body: Record<string, unknown>) => open(session, body, 'water', P.inspect[0]!, b => {
      const result = b.result === 'pass' || b.result === 'fail' ? b.result : null, parameter = text(b.parameter, 3, 80), lab = b.reference === undefined || b.reference === '' ? undefined : text(b.reference, 3, 40);
      if (!result) return 'invalid_result';
      if (!parameter || lab === null) return 'invalid_note';
      return { status: result === 'fail' ? 'restricted' : 'recorded', detail: { result, parameter: redactNote(parameter, 80), ...(lab ? { reference: lab } : {}) } };
    }, async (tx, rec, c) => {
      if (rec.detail.result === 'fail') await alerts(tx, c.s, c.temple, c.at, rec, 'water_restricted', `Drinking water restricted: ${rec.areaName}`, `A water test failed at ${rec.areaName} (${rec.number}). Do not use it until a passing retest releases it.`, true);
    }),
    async releaseWater(session: string, body: Record<string, unknown>) {
      return move(session, body, 'water', 'release', P.waterRelease, (rec, by, b) => {
        if (rec.status !== 'restricted') return 'not_restricted';
        if (rec.by === by) return 'self_review_refused';
        const note = text(b.note, 5, 200);
        return note ? { status: 'released', detail: { releaseNote: redactNote(note, 200) } } : 'note_required';
      });
    },

    // ---- Pest control. ----
    pest: (session: string, body: Record<string, unknown>) => open(session, body, 'pest', P.perform, b => {
      const pest = choice(b.pest, pestKinds), severity = choice(b.severity, [['critical'], ['major'], ['minor']]), treatment = b.treatment === undefined || b.treatment === '' ? undefined : text(b.treatment, 3, 200);
      if (!pest) return 'invalid_pest';
      if (!severity) return 'invalid_severity';
      if (treatment === null) return 'invalid_note';
      return { status: 'open', detail: { pest, severity, ...(treatment ? { treatment: redactNote(treatment, 200) } : {}) } };
    }, async (tx, rec, c) => { if (rec.detail.severity === 'critical') await alerts(tx, c.s, c.temple, c.at, rec, 'pest_critical', `Critical pest report: ${rec.areaName}`, `${rec.number} needs a supervisor.`, false); }),
    async resolvePest(session: string, body: Record<string, unknown>) {
      return move(session, body, 'pest', 'resolve', P.inspect, (rec, by, b) => {
        if (rec.status !== 'open' && rec.status !== 'reopened') return 'not_open';
        if (rec.by === by) return 'self_review_refused';
        const note = text(b.note, 5, 200);
        return note ? { status: 'resolved', detail: { resolution: redactNote(note, 200) } } : 'note_required';
      });
    },
    async reopenPest(session: string, body: Record<string, unknown>) {
      return move(session, body, 'pest', 'reopen', [P.perform], (rec, _by, b) => {
        if (rec.status !== 'resolved') return 'not_resolved';
        const note = text(b.reason, 5, 200);
        return note ? { status: 'reopened', reopen: true, detail: { reopenReason: redactNote(note, 200) } } : 'reason_required';
      });
    },

    // ---- Hazards. Reporting needs sanitation.hazard.report; only the Executive Officer (slot.configure) closes one. ----
    hazard: (session: string, body: Record<string, unknown>) => open(session, body, 'hazard', 'sanitation.hazard.report', b => {
      const hazard = choice(b.hazard, hazardKinds.map(k => [k[0], k[1]])), description = text(b.description, 5, 300);
      if (!hazard) return 'invalid_hazard';
      if (!description) return 'description_required';
      return { status: 'open', detail: { hazard, manualEntry: manualEntryKinds.includes(hazard), description: redactNote(description, 300) } };
    }, async (tx, rec, c) => {
      await alerts(tx, c.s, c.temple, c.at, rec, 'hazard_escalation', `Hazard reported: ${rec.areaName}`, rec.detail.manualEntry
        ? `${rec.number}: manual entry is not permitted. No cleaning round can be assigned here until the Executive Officer arranges a mechanised or licensed method.` : `${rec.number} needs attention.`, true);
    }),
    async closeHazard(session: string, body: Record<string, unknown>) {
      return move(session, body, 'hazard', 'close', P.hazardClose, (rec, _by, b) => {
        if (rec.status !== 'open') return 'not_open';
        const method = choice(b.method, closeMethods), note = text(b.note, 5, 300);
        if (!method) return 'method_required';
        return note ? { status: 'resolved', detail: { closedBy: method, closeNote: redactNote(note, 300) } } : 'note_required';
      });
    },

    // ---- Reads: the register of this temple (own temple only), newest first; ?kind= and ?status= narrow it. ----
    async list(session: string, kind?: string, status?: string) {
      const op = await operation(session, 'sanitation.registers.read');
      const { temple, place } = await ctx.myTemple(op);
      await ctx.require(op, [P.perform, ...P.read], place, temple.id);
      const all = (await store.find('sanitationRecords', { institution: temple.id })).filter(r => (!kind || r.kind === kind) && (!status || r.status === status));
      const restricted = all.filter(r => r.kind === 'water' && r.status === 'restricted').map(r => r.areaId);
      const blocked = all.filter(r => r.kind === 'hazard' && r.status === 'open' && r.detail.manualEntry === true).map(r => r.areaId);
      return { records: all.sort((a, b) => b.at.localeCompare(a.at)), restrictedWaterPoints: [...new Set(restricted)], manualCleaningBlocked: [...new Set(blocked)] };
    },
  };
}
