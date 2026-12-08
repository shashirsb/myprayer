// Calendar and ritual fulfilment (module 11): the configuration behind the calendar.
//   - The effective CR-1 … CR-12 settings for a temple (src/rituals-policy.ts), from the approved pilot-rule versions of its district.
//   - Calendar sources (CR-11): statewide panchanga editions (Ministry registry operator proposes, a different registry approver decides,
//     the temple's executive officer adopts one edition) and temple utsava calendars (the executive officer submits, the jurisdictional
//     catalogue reviewer decides). Entries are fixed at proposal and checksummed; every occurrence scheduled from a source keeps its provenance.
//   - Priest qualifications (CR-5): recorded by a staff-assignment proposer, verified by a different staff-assignment approver, revocable;
//     and the qualifications each seva requires at the temple (executive officer).
// Every allowed and refused action is evidenced on the shared chain, like the rest of the module.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation, Place } from './fund-core.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, addDays, hospitalityCore, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, RitualAdoption, RitualQualification, RitualSevaProfile, RitualSource, RitualSourceEntry } from './hospitality-store.ts';
import type { TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { qualificationLabels, ritualSettings, ritualsPolicy, tithiNames } from './rituals-policy.ts';
import type { RitualSettings } from './rituals-policy.ts';
import type { RitualsOptions } from './rituals.ts';
import { istDay } from './settlement.ts';

const P = ritualsPolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
export const personPattern = /^[A-Za-z0-9._@-]{1,80}$/;

// ---- Effective settings for one temple (CR-1 … CR-12) ----
export async function settingsFor(store: Pick<HospitalityStore, 'find'>, temple: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>, production: boolean) {
  const approved = await store.find('rules', { scopeKey: temple.stateScope + '|' + temple.jurisdiction, status: 'approved' }, 500);
  return ritualSettings(approved.filter(v => v.rule.startsWith('CR-')), production);
}
export type EffectiveSettings = Awaited<ReturnType<typeof settingsFor>>;

// ---- Calendar sources ----
// Entries as fixed at proposal: sorted, numbered per day, validated, at most 800.
export function parseEntries(raw: unknown, validFrom: string, validTo: string): { entries: RitualSourceEntry[] } | { error: string } {
  const rows: Record<string, unknown>[] = Array.isArray(raw) ? raw as Record<string, unknown>[]
    : typeof raw === 'string' ? raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
      const [day, tithi, paksha, festival] = l.split(/\s*[;|]\s*/);
      return { day, tithi: tithi || undefined, paksha: paksha || undefined, festival: festival || undefined };
    }) : [];
  if (!rows.length || rows.length > 800) return { error: 'invalid_entries' };
  const entries: RitualSourceEntry[] = [];
  for (const r of rows) {
    const day = validDay(r.day) ? r.day : null;
    const tithi = r.tithi === undefined || r.tithi === null || r.tithi === '' ? undefined : typeof r.tithi === 'string' && tithiNames.includes(r.tithi.toLowerCase()) ? r.tithi.toLowerCase() : null;
    const paksha = r.paksha === undefined || r.paksha === null || r.paksha === '' ? undefined : r.paksha === 'shukla' || r.paksha === 'krishna' ? r.paksha : null;
    const festival = r.festival === undefined || r.festival === null || r.festival === '' ? undefined : text(r.festival, 3, 80);
    if (!day || day < validFrom || day > validTo || tithi === null || paksha === null || festival === null || (!tithi && !festival)) return { error: 'invalid_entries' };
    entries.push({ ref: '', day, ...(tithi ? { tithi } : {}), ...(paksha ? { paksha } : {}), ...(festival ? { festival } : {}) });
  }
  entries.sort((a, b) => a.day.localeCompare(b.day) || (a.festival ?? '').localeCompare(b.festival ?? ''));
  const perDay = new Map<string, number>();
  for (const e of entries) { const n = (perDay.get(e.day) ?? 0) + 1; perDay.set(e.day, n); e.ref = e.day + '#' + n; }
  return { entries };
}
export const checksumOf = (entries: RitualSourceEntry[]) => createHash('sha256').update(JSON.stringify(entries.map(e => [e.ref, e.day, e.tithi ?? '', e.paksha ?? '', e.festival ?? '']))).digest('hex');

// The approved sources a temple may schedule from (CR-11): its adopted panchanga edition (or, when adoption is not required, every approved
// panchanga of its state) and its own approved utsava calendars.
export async function sourcesFor(store: Pick<HospitalityStore, 'find' | 'get'>, temple: TempleRecord, settings: RitualSettings) {
  const adoption = await store.get('ritualAdoptions', temple.id);
  const state = settings.sourceKinds.includes('panchanga')
    ? (await store.find('ritualSources', { scope: 'state', stateScope: temple.stateScope, kind: 'panchanga', status: 'approved' }, 200))
      .filter(s => settings.requireAdoption ? s.id === adoption?.sourceId : true) : [];
  const own = settings.sourceKinds.includes('utsava') ? await store.find('ritualSources', { scope: 'temple', institution: temple.id, kind: 'utsava', status: 'approved' }, 200) : [];
  return { adoption, sources: [...state, ...own] };
}
// Festivals and tithis from those sources in a window (for the calendar page and the scheduling form).
export function upcoming(sources: RitualSource[], from: string, to: string) {
  const festivals = new Map<string, { sourceId: string; sourceNumber: string; kind: string; festival: string; days: string[] }>();
  for (const s of sources) for (const e of s.entries) {
    if (!e.festival || e.day < from || e.day > to) continue;
    const k = s.id + '|' + e.festival;
    const f = festivals.get(k) ?? { sourceId: s.id, sourceNumber: s.number, kind: s.kind, festival: e.festival, days: [] };
    f.days.push(e.day);
    festivals.set(k, f);
  }
  return [...festivals.values()].sort((a, b) => a.days[0].localeCompare(b.days[0]));
}

// ---- Qualifications ----
// A priest's current, verified qualification codes on a day (not revoked; valid on the day).
export async function verifiedCodes(store: Pick<HospitalityStore, 'find'> | Pick<HospitalityTx, 'find'>, institution: string, personId: string, day: string) {
  const all = await (store as Pick<HospitalityStore, 'find'>).find('ritualQualifications', { institution, personId, status: 'verified' });
  return [...new Set(all.filter(q => !q.validUntil || q.validUntil >= day).map(q => q.code))].sort();
}
export const profileKey = (institution: string, itemId: string) => institution + ':' + itemId;

export function makeRitualConfig(store: HospitalityStore, access: FundAccess, options: RitualsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs } = core;
  const production = !!options.production;
  const settingsOf = (t: TempleRecord) => settingsFor(store, t, production);
  async function gate(op: Operation, temple: TempleRecord, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'ritual_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }
  // Ministry place of a statewide source, and the permission check (an authority action is decided against the proposer).
  const statePlace = (stateScope: string): Place => ({ id: stateScope });
  const ministryOf = (op: Operation) => {
    const a = op.actor.assignment;
    return a && assignmentWorkspace(a.role) === 'ministry' ? a : null;
  };
  async function permitted(op: Operation, permission: string, place: Place, record?: string, initiatorPersonId?: string) {
    const d = core.decide(op, permission, place, initiatorPersonId ? { initiatorPersonId, amountMinor: 0 } : {});
    if (d) return d;
    return refuse(op, core.reasonFor(op, [permission], place), 403, place, record);
  }
  const sourceFacts = (s: RitualSource) => ({ source: s.id, sourceNumber: s.number, sourceKind: s.kind, scope: s.scope, edition: redactText(s.edition, 60), checksum: s.checksum, entries: s.entries.length });
  async function workforcePriests(temple: TempleRecord, at: Date) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    return staff.filter(a => a.enabled && a.assignments.some(x => x.institution === temple.id && !x.revoked && new Date(x.validFrom) <= at && (!x.validUntil || new Date(x.validUntil) > at)
      && grantedPermissions(x).includes(P.fulfil))).map(a => a.personId).sort();
  }

  return {
    settingsOf,

    // ---- Calendar sources: list (temple or Ministry view). ----
    async sources(session: string) {
      const op = await operation(session, 'ritual.source.list');
      const m = ministryOf(op);
      if (m) {
        if (![P.sourcePropose, P.sourceApprove, P.utsavaApprove, ...P.ministry].some(p => grantedPermissions(m).includes(p))) return refuse(op, 'permission_denied', 403);
        const stateScope = m.institution;
        const all = (await store.find('ritualSources', { stateScope }, 500)).filter(s => s.scope === 'state' || !m.jurisdiction || s.jurisdiction === m.jurisdiction);
        await store.record(event(op, 'allowed', statePlace(stateScope), stateScope, { sources: all.length }));
        return { workspace: 'ministry' as const, stateScope, jurisdiction: m.jurisdiction ?? null, personId: op.actor.personId, sources: all.map(s => ({ ...s, entries: [] as RitualSourceEntry[], entryCount: s.entries.length })),
          can: { propose: grantedPermissions(m).includes(P.sourcePropose), approve: grantedPermissions(m).includes(P.sourceApprove), review: grantedPermissions(m).includes(P.utsavaApprove) } };
      }
      const { temple, place } = await core.ownTemple(op, [...P.read], true);
      const s = await settingsOf(temple);
      const { adoption, sources } = await sourcesFor(store, temple, s.settings);
      const statewide = await store.find('ritualSources', { scope: 'state', stateScope: temple.stateScope, kind: 'panchanga', status: 'approved' }, 200);
      const own = await store.find('ritualSources', { scope: 'temple', institution: temple.id }, 200);
      const today = istDay(op.at);
      await store.record(event(op, 'allowed', place, temple.id, { adopted: adoption?.sourceNumber ?? 'none', available: sources.length }));
      return { workspace: 'temple' as const, temple, today, personId: op.actor.personId, adoption, statewide: statewide.map(x => ({ ...x, entries: [] as RitualSourceEntry[], entryCount: x.entries.length })),
        own: own.map(x => ({ ...x, entries: [] as RitualSourceEntry[], entryCount: x.entries.length })), festivals: upcoming(sources, today, addDays(today, 120)),
        settings: { sourceKinds: s.settings.sourceKinds, requireAdoption: s.settings.requireAdoption, source: s.sources['CR-11'] },
        can: { configure: can(op, P.configure, place) } };
    },
    // ---- One source with its entries (Ministry in scope, or the temple whose source it is or that may adopt it). ----
    async source(session: string, id: string) {
      const op = await operation(session, 'ritual.source.read');
      const s = typeof id === 'string' && uuidPattern.test(id) ? await store.get('ritualSources', id) : null;
      const m = ministryOf(op);
      let ok = false;
      if (s && m) ok = m.institution === s.stateScope && (s.scope === 'state' || !m.jurisdiction || m.jurisdiction === s.jurisdiction)
        && [P.sourcePropose, P.sourceApprove, P.utsavaApprove, ...P.ministry].some(p => grantedPermissions(m).includes(p));
      if (s && !m) {
        const institution = op.actor.assignment?.institution;
        const temple = institution ? await options.registry.temple(institution) : null;
        ok = !!temple && P.read.some(p => can(op, p, placeOf({ institution: temple.id, jurisdiction: temple.jurisdiction }), readAs(op)))
          && (s.scope === 'state' ? s.stateScope === temple.stateScope : s.institution === temple.id);
      }
      if (!s || !ok) return refuse(op, s ? 'permission_denied' : 'source_not_found', s ? 403 : 404);
      await store.record(event(op, 'allowed', s.scope === 'state' ? statePlace(s.stateScope) : { id: s.institution!, jurisdiction: s.jurisdiction }, s.id, sourceFacts(s)));
      return { source: s, personId: op.actor.personId,
        can: { decide: s.status === 'proposed' && !!m && grantedPermissions(m).includes(s.scope === 'state' ? P.sourceApprove : P.utsavaApprove) && s.proposedBy !== op.actor.personId } };
    },
    // ---- Propose a source: statewide panchanga (Ministry registry operator) or temple utsava calendar (executive officer). ----
    async proposeSource(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.source.propose');
      const m = ministryOf(op);
      const scope = m ? 'state' as const : 'temple' as const;
      let place: Place, stateScope: string, temple: TempleRecord | null = null;
      if (m) {
        stateScope = m.institution; place = statePlace(stateScope);
        await permitted(op, P.sourcePropose, place);
      } else {
        const own = await core.ownTemple(op, [P.configure]);
        temple = own.temple; place = own.place; stateScope = temple.stateScope;
        const s = await gate(op, temple, place);
        if (!s.settings.sourceKinds.includes('utsava')) return refuse(op, 'source_kind_not_allowed', 409, place, temple.id, { kind: 'utsava' });
      }
      const kind = scope === 'state' ? 'panchanga' as const : 'utsava' as const;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const title = text(body.title, 5, 120), publisher = text(body.publisher, 3, 120), edition = text(body.edition, 2, 60), reason = text(body.reason, 5, 250);
      const validFrom = validDay(body.validFrom) ? body.validFrom : null, validTo = validDay(body.validTo) ? body.validTo : null;
      const span = validFrom && validTo ? (Date.parse(validTo) - Date.parse(validFrom)) / 86_400_000 : -1;
      const invalid = !requestKey ? 'request_key_required' : !title ? 'invalid_title' : !publisher ? 'invalid_publisher' : !edition ? 'invalid_edition'
        : !validFrom || !validTo || span < 0 || span > 400 ? 'invalid_validity' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple?.id ?? stateScope, { field: invalid });
      const parsed = parseEntries(body.entries, validFrom!, validTo!);
      if ('error' in parsed) return refuse(op, parsed.error, 400, place, temple?.id ?? stateScope, { field: 'entries' });
      const checksum = checksumOf(parsed.entries);
      const print = fingerprint({ kind, title, publisher, edition, validFrom, validTo, checksum });
      return guarded(op, place, temple?.id ?? stateScope, async tx => {
        const [seen] = await tx.find('ritualSources', { requestKey: requestKey! });
        if (seen) {
          if (seen.proposedBy !== op.actor.personId || fingerprint({ kind: seen.kind, title: seen.title, publisher: seen.publisher, edition: seen.edition, validFrom: seen.validFrom, validTo: seen.validTo, checksum: seen.checksum }) !== print) {
            throw new Refusal('request_key_reused', 409, { sourceNumber: seen.number });
          }
          await tx.append(event(op, 'allowed', place, seen.id, { ...sourceFacts(seen), replayed: true }));
          return { source: seen, replayed: true };
        }
        const counterOwner = temple ? temple.id : stateScope;
        const seq = await tx.nextNumber(counterOwner, kind === 'panchanga' ? 'RITUAL-PNC' : 'RITUAL-UTS');
        const prefix = temple ? temple.registryCode ?? temple.id : stateScope;
        const s: RitualSource = { id: randomUUID(), number: `${prefix}/${kind === 'panchanga' ? 'PNC' : 'UTS'}/${String(seq).padStart(4, '0')}`, seq, scope, scopeKey: scope + ':' + (temple?.id ?? stateScope),
          kind, stateScope, ...(temple ? { jurisdiction: temple.jurisdiction, institution: temple.id } : m!.jurisdiction ? { jurisdiction: m!.jurisdiction } : {}),
          title: title!, publisher: publisher!, edition: edition!, validFrom: validFrom!, validTo: validTo!, checksum, entries: parsed.entries, status: 'proposed', open: true,
          requestKey: requestKey!, proposedBy: op.actor.personId, proposedRole: op.actor.assignment!.role, proposedAt: tx.now().toISOString(), reason: reason!, ...synthetic(op) };
        if (await tx.insert('ritualSources', s) === 'duplicate') throw new Refusal('source_already_open', 409, { title: redactText(title!, 80) });
        await tx.append(event(op, 'allowed', place, s.id, { ...sourceFacts(s), title: redactText(s.title, 120), publisher: redactText(s.publisher, 120), validFrom: s.validFrom, validTo: s.validTo, reason: redactText(reason!) }));
        return { source: s, replayed: false };
      });
    },
    // ---- Decide a proposed source: statewide by a different registry approver; temple utsava by the jurisdictional reviewer. ----
    async decideSource(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.source.decide');
      const s = typeof body.source === 'string' && uuidPattern.test(body.source) ? await store.get('ritualSources', body.source) : null;
      if (!s) return refuse(op, 'source_not_found', 404);
      const place = s.scope === 'state' ? statePlace(s.stateScope) : { id: s.institution!, jurisdiction: s.jurisdiction };
      const permission = s.scope === 'state' ? P.sourceApprove : P.utsavaApprove;
      if (s.proposedBy === op.actor.personId && grantedPermissions(op.actor.assignment ?? { role: '' } as never).includes(permission)) return refuse(op, 'self_review_refused', 403, place, s.id);
      // The jurisdictional reviewer's authority is checked against the state and the temple's jurisdiction (as for catalogue offerings);
      // the evidence stays at the temple.
      const authority = await permitted(op, permission, s.scope === 'state' ? place : { id: s.stateScope, jurisdiction: s.jurisdiction }, s.id, s.proposedBy);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const note = text(body.note, 5, 300);
      if (!decision || !note) return refuse(op, !decision ? 'invalid_decision' : 'note_required', 400, place, s.id);
      return guarded(op, place, s.id, async tx => {
        const at = tx.now().toISOString();
        const outcome = decision === 'approve' ? 'approved' as const : 'rejected' as const;
        const d = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome, note: note!, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) };
        if (!await tx.update('ritualSources', s.id, { status: 'proposed' }, { status: outcome, decision: d }, ['open'])) throw new Refusal('source_already_decided', 409);
        await tx.append({ ...event(op, 'allowed', place, s.id, { ...sourceFacts(s), decision: outcome, proposedBy: s.proposedBy, note: redactText(note!), authorityReference: redactText(authority.authorityReference ?? '') }),
          action: 'ritual.source.' + (decision === 'approve' ? 'approve' : 'reject') });
        return { source: { ...s, status: outcome, decision: d } };
      });
    },
    // ---- Adopt an approved statewide panchanga edition for the temple (executive officer). ----
    async adoptSource(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.source.adopt');
      const { temple, place } = await core.ownTemple(op, [P.configure]);
      const settings = await gate(op, temple, place);
      const s = typeof body.source === 'string' && uuidPattern.test(body.source) ? await store.get('ritualSources', body.source) : null;
      if (!s || s.scope !== 'state' || s.stateScope !== temple.stateScope) return refuse(op, 'source_not_found', 404, place, temple.id);
      if (s.status !== 'approved') return refuse(op, 'source_not_approved', 409, place, s.id, sourceFacts(s));
      if (!settings.settings.sourceKinds.includes('panchanga')) return refuse(op, 'source_kind_not_allowed', 409, place, s.id, { kind: 'panchanga' });
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, s.id);
      return guarded(op, place, s.id, async tx => {
        const existing = await tx.get('ritualAdoptions', temple.id);
        if (existing?.sourceId === s.id) {
          await tx.append(event(op, 'allowed', place, s.id, { ...sourceFacts(s), replayed: true }));
          return { adoption: existing, replayed: true };
        }
        const at = tx.now().toISOString(), me = op.actor.personId;
        const next: RitualAdoption = { key: temple.id, institution: temple.id, jurisdiction: temple.jurisdiction, sourceId: s.id, sourceNumber: s.number, edition: s.edition, checksum: s.checksum,
          adoptedBy: me, adoptedAt: at, version: (existing?.version ?? 0) + 1,
          history: [...(existing?.history ?? []), entry(me, at, 'adopted', { source: s.number, ...(existing ? { replaces: existing.sourceNumber } : {}), reason: redactText(reason!, 120) })], ...synthetic(op) };
        if (existing) { if (!await tx.update('ritualAdoptions', temple.id, { version: existing.version }, next)) throw new Refusal('adoption_changed_meanwhile', 409); }
        else if (await tx.insert('ritualAdoptions', next) === 'duplicate') throw new Refusal('adoption_changed_meanwhile', 409);
        await tx.append(event(op, 'allowed', place, s.id, { ...sourceFacts(s), replaces: existing?.sourceNumber ?? 'none', reason: redactText(reason!) }));
        return { adoption: next, replayed: false };
      });
    },

    // ---- Qualifications and seva requirements (temple). ----
    async qualifications(session: string) {
      const op = await operation(session, 'ritual.qualification.list');
      const { temple, place } = await core.ownTemple(op, [...P.read, P.qualifyRecord, P.qualifyVerify], true);
      const s = await settingsOf(temple);
      const [records, profiles] = await Promise.all([store.find('ritualQualifications', { institution: temple.id }, 5000), store.find('ritualSevaProfiles', { institution: temple.id }, 2000)]);
      const priests = await workforcePriests(temple, op.at);
      await store.record(event(op, 'allowed', place, temple.id, { qualifications: records.length, profiles: profiles.length }));
      return { temple, personId: op.actor.personId, priests, records: records.sort((a, b) => a.personId.localeCompare(b.personId) || a.code.localeCompare(b.code)), profiles,
        codes: qualificationLabels.filter(([k]) => s.settings.qualificationCodes.includes(k)), required: s.settings.requireQualifications, source: s.sources['CR-5'],
        can: { record: can(op, P.qualifyRecord, place), verify: can(op, P.qualifyVerify, place, readAs(op)), configure: can(op, P.configure, place) } };
    },
    async recordQualification(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.qualification.record');
      const { temple, place } = await core.ownTemple(op, [P.qualifyRecord]);
      const s = await gate(op, temple, place);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const personId = typeof body.person === 'string' && personPattern.test(body.person) ? body.person : null;
      const code = typeof body.code === 'string' && s.settings.qualificationCodes.includes(body.code) ? body.code : null;
      const evidence = text(body.evidence, 3, 120);
      const validUntil = body.validUntil === undefined || body.validUntil === '' ? undefined : validDay(body.validUntil) ? body.validUntil : null;
      const invalid = !requestKey ? 'request_key_required' : !personId ? 'person_required' : !code ? 'invalid_qualification' : !evidence ? 'evidence_required'
        : validUntil === null || (validUntil && validUntil < istDay(op.at)) ? 'invalid_valid_until' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      if (!(await workforcePriests(temple, op.at)).includes(personId!)) return refuse(op, 'not_a_temple_priest', 409, place, temple.id, { person: personId! });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('ritualQualifications', { institution: temple.id, requestKey: requestKey! });
        if (seen) {
          if (seen.personId !== personId || seen.code !== code || seen.recordedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          return { qualification: seen, replayed: true };
        }
        const q: RitualQualification = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, personId: personId!, code: code!, evidence: evidence!,
          ...(validUntil ? { validUntil } : {}), status: 'recorded', open: true, requestKey: requestKey!, recordedBy: op.actor.personId, recordedAt: tx.now().toISOString(), ...synthetic(op) };
        if (await tx.insert('ritualQualifications', q) === 'duplicate') throw new Refusal('qualification_exists', 409, { person: personId!, code: code! });
        await tx.append(event(op, 'allowed', place, q.id, { qualification: q.id, person: personId!, code: code!, evidence: redactText(evidence!, 120), validUntil: validUntil ?? 'none' }));
        return { qualification: q, replayed: false };
      });
    },
    async verifyQualification(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.qualification.verify');
      const q = typeof body.qualification === 'string' && uuidPattern.test(body.qualification) ? await store.get('ritualQualifications', body.qualification) : null;
      const place = q ? placeOf(q) : null;
      if (q && place && q.recordedBy === op.actor.personId && grantedPermissions(op.actor.assignment ?? { role: '' } as never).includes(P.qualifyVerify)) return refuse(op, 'self_review_refused', 403, place, q.id);
      await require(op, [P.qualifyVerify], place, q?.id, q ? { initiatorPersonId: q.recordedBy, amountMinor: 0 } : undefined);
      const temple = (await options.registry.temple(q!.institution))!;
      await gate(op, temple, place!);
      return guarded(op, place!, q!.id, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.update('ritualQualifications', q!.id, { status: 'recorded' }, { status: 'verified', verifiedBy: op.actor.personId, verifiedAt: at })) throw new Refusal('qualification_not_recorded', 409);
        await tx.append(event(op, 'allowed', place!, q!.id, { qualification: q!.id, person: q!.personId, code: q!.code, recordedBy: q!.recordedBy }));
        return { qualification: { ...q!, status: 'verified' as const, verifiedBy: op.actor.personId, verifiedAt: at } };
      });
    },
    async revokeQualification(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.qualification.revoke');
      const q = typeof body.qualification === 'string' && uuidPattern.test(body.qualification) ? await store.get('ritualQualifications', body.qualification) : null;
      const place = q ? placeOf(q) : null;
      await require(op, [P.qualifyRecord, P.qualifyVerify], place, q?.id, q ? { initiatorPersonId: 'revoke:' + q.recordedBy, amountMinor: 0 } : undefined);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place!, q!.id);
      return guarded(op, place!, q!.id, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.update('ritualQualifications', q!.id, { status: ['recorded', 'verified'] }, { status: 'revoked', revokedBy: op.actor.personId, revokedAt: at, revokeReason: reason! }, ['open'])) {
          throw new Refusal('qualification_already_revoked', 409);
        }
        await tx.append(event(op, 'allowed', place!, q!.id, { qualification: q!.id, person: q!.personId, code: q!.code, reason: redactText(reason!) }));
        return { qualification: { ...q!, status: 'revoked' as const, revokedBy: op.actor.personId, revokedAt: at, revokeReason: reason! } };
      });
    },
    // Set the qualifications a seva requires at the temple (executive officer); versioned.
    async setSevaProfile(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.seva.profile');
      const { temple, place } = await core.ownTemple(op, [P.configure]);
      const s = await gate(op, temple, place);
      const item = typeof body.seva === 'string' && uuidPattern.test(body.seva) && options.catalogue ? await options.catalogue.item(body.seva) : null;
      if (!item || item.institution !== temple.id) return refuse(op, 'seva_not_found', 404, item ? { id: item.institution, jurisdiction: item.jurisdiction } : place, item?.id);
      if (item.kind !== 'seva') return refuse(op, 'not_a_seva', 409, place, item.id);
      const raw = Array.isArray(body.required) ? body.required : typeof body.required === 'string' ? body.required.split(',') : [];
      const required = [...new Set(raw.map(x => String(x).trim()).filter(Boolean))].sort();
      if (required.some(c => !s.settings.qualificationCodes.includes(c))) return refuse(op, 'invalid_qualification', 400, place, item.id, { field: 'required' });
      return guarded(op, place, item.id, async tx => {
        const key = profileKey(temple.id, item.id), at = tx.now().toISOString(), me = op.actor.personId;
        const existing = await tx.get('ritualSevaProfiles', key);
        if (existing && existing.required.join(',') === required.join(',')) return { profile: existing, replayed: true };
        const next: RitualSevaProfile = { key, institution: temple.id, jurisdiction: temple.jurisdiction, itemId: item.id, itemName: item.name, required, version: (existing?.version ?? 0) + 1,
          updatedBy: me, updatedAt: at, history: [...(existing?.history ?? []), entry(me, at, 'required', { codes: required.join(',') || 'none' })], ...synthetic(op) };
        if (existing) { if (!await tx.update('ritualSevaProfiles', key, { version: existing.version }, next)) throw new Refusal('profile_changed_meanwhile', 409); }
        else if (await tx.insert('ritualSevaProfiles', next) === 'duplicate') throw new Refusal('profile_changed_meanwhile', 409);
        await tx.append(event(op, 'allowed', place, item.id, { seva: item.id, required: required.join(',') || 'none', version: next.version }));
        return { profile: next, replayed: false };
      });
    },
  };
}
export type RitualConfig = ReturnType<typeof makeRitualConfig>;
