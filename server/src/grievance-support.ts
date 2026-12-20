// Devotee support around the grievance case (module 10, pre-GCP batch 5: M10-01 … M10-04). Additive to src/grievances.ts:
//   M10-01  lost property (found items stored, lost-item reports, matching, handover to a checked claimant; valuables released by a second
//           help-desk person; unclaimed items disposed of only after the rule's period) and lost persons (missing-person reports with restricted
//           details for children and vulnerable people, escalation after the rule's minutes, reunion with a checked guardian by a second person);
//   M10-02  attachments (type checked from the content, size and count limits, opened only by the help desk and the assigned officer), appeals
//           that reopen a resolved case for a different officer, one feedback per case, metadata exports approved by a second person with
//           oversight, and abuse controls on the public page (keyed hash of the source address, rate limit, duplicate window, two-person blocks);
//   M10-03  a simulated helpline/IVR (development only), one-time codes sent by SMS for private status and recovery (hashed, expiring,
//           attempt-limited, rate-limited) and status SMS with the devotee's opt-in through the shared devotee-notice outbox (SH-03);
//   M10-04  assisted access-code recovery at the help desk: the code goes again by SMS to the number on the case, never to the staff screen.
// Rules GR-9 … GR-18 (src/grievance-rules.ts) are PROPOSED values read per temple from the Ministry rule path; none is departmental policy.
// Evidence carries identifiers, counts and flags only: never complaint text, names, phone numbers, addresses, file content or codes.
import { ownCase } from './roles.ts';
import { forLine } from './approval-line.ts';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import type { DevoteeNotices } from './devotee-notices.ts';
import type { EvidenceInput } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { grievancePolicy, categoryLabel } from './grievance-policy.ts';
import { supportFamily } from './grievance-rules.ts';
import type { SupportSettings } from './grievance-rules.ts';
import type { GrievanceOptions, Grievances } from './grievances.ts';
import { prose, publicStatus } from './grievances.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { GrievanceCase, HospitalityStore, HospitalityTx, SupportRecord } from './hospitality-store.ts';
import type { TempleRecord } from './registry.ts';
import type { RitualDelivery } from './rituals.ts';
import { istDay } from './settlement.ts';

const G = grievancePolicy;
const P = G.permissions;
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const digest = (v: string) => createHash('sha256').update(v).digest('hex');
const fingerprint = (value: object) => digest(JSON.stringify(value)).slice(0, 32);
const phonePattern = /^[6-9]\d{9}$/;
const referencePattern = /^([A-Z0-9][A-Z0-9-]{1,40})\/GRV\/(\d{6})$/;
const keyOf = (v: unknown) => typeof v === 'string' && keyPattern.test(v) ? v : null;
const phoneOf = (v: unknown) => { const raw = typeof v === 'string' ? v.trim().replace(/^(\+?91)[\s-]?/, '').replace(/[\s-]/g, '') : ''; return phonePattern.test(raw) ? raw : null; };
const mask = (phone: string) => '••••••' + phone.slice(-4);
const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : null;
const yes = (v: unknown) => v === true || v === 'yes' || v === 'on' || v === 'true';
const minutes = (n: number) => n * 60_000;
const days = (n: number) => n * 86_400_000;

export const itemCategories: [string, string, string][] = [['bag', 'Bag or luggage', 'ಚೀಲ ಅಥವಾ ಲಗೇಜು'], ['phone', 'Mobile phone', 'ಮೊಬೈಲ್ ಫೋನ್'], ['wallet', 'Wallet or purse', 'ಪರ್ಸ್'],
  ['jewellery', 'Jewellery', 'ಆಭರಣ'], ['documents', 'Documents or cards', 'ದಾಖಲೆಗಳು ಅಥವಾ ಕಾರ್ಡ್‌ಗಳು'], ['keys', 'Keys', 'ಕೀಲಿಗಳು'], ['clothing', 'Clothing or footwear', 'ಬಟ್ಟೆ ಅಥವಾ ಪಾದರಕ್ಷೆ'], ['other', 'Something else', 'ಇತರೆ']];
export const identityKinds: [string, string][] = [['photo-identity-seen', 'Photo identity document seen (number not recorded)'], ['known-to-staff', 'Known to temple staff'], ['other-proof', 'Other proof of ownership seen']];
export const personKinds: [string, string, boolean][] = [['child', 'Child (under 18)', true], ['elderly', 'Elderly person', true], ['disabled', 'Person with a disability', true], ['adult', 'Adult', false]];
export const callbackOutcomes: [string, string][] = [['complaint-recorded', 'Complaint recorded for the caller'], ['answered', 'Question answered on the call'], ['no-answer', 'No answer after two tries']];
const seriesOf = { 'found-item': 'FND', 'lost-report': 'LST', missing: 'MSP', appeal: 'APL', export: 'EXP', block: 'BLK', callback: 'CBK' } as const;
type Numbered = keyof typeof seriesOf;
const sniff = (b: Buffer) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'image/jpeg'
  : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png' : b.subarray(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf' : null;

export type SupportOptions = GrievanceOptions & { notices: DevoteeNotices; grievances: Grievances; ritualDelivery?: RitualDelivery };

export function makeGrievanceSupport(store: HospitalityStore, access: FundAccess, options: SupportOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, readAs, moduleOf } = core;
  const clock = options.clock ?? (() => new Date());
  const g = options.grievances;
  const key = createHmac('sha256', options.grievanceKey ?? randomBytes(32)).update('myprayer-grievance-support').digest();
  const sourceOf = (institution: string, address: string) => createHmac('sha256', key).update('intake-source|' + institution + '|' + address).digest('base64url').slice(0, 22);
  const codeDigestOf = (id: string, code: string) => createHmac('sha256', key).update('challenge|' + id + '|' + code).digest('hex');
  const settingsOf = async (institution: string) => {
    const t = await options.registry.temple(institution);
    return forLine(await supportFamily.forTemple(store as never, { stateScope: t?.stateScope ?? '', jurisdiction: t?.jurisdiction ?? '' }, !!options.production), t);
  };
  const S = async (institution: string): Promise<SupportSettings> => (await settingsOf(institution)).settings;
  const facts = (r: SupportRecord) => ({ record: r.id, type: r.type, ...(r.number ? { number: r.number } : {}), status: r.status });
  const caseFacts = (c: Pick<GrievanceCase, 'id' | 'number'>) => ({ case: c.id, caseNumber: c.number });
  const isRoute = (op: Operation, place: Place) => can(op, P.route, place);
  // The decider of a lost property release or a block: the help desk, and whoever holds support.request.decide (the EO of an EO-final one-line temple).
  const isDecider = (op: Operation, place: Place) => can(op, P.decide, place);
  const isOverseer = (op: Operation, place: Place) => P.oversight.some(p => can(op, p, place, readAs(op)));
  const isAssignee = (op: Operation, c: GrievanceCase) => !!c.assignee && c.assignee.personId === op.actor.personId && c.assignee.assignmentId === op.actor.assignment?.id
    && can(op, P.resolve, placeOf(c), { caseId: c.assignee.caseRef });
  const templeOf = async (id: string) => (await options.registry.temple(id))!;
  const templeByCode = async (code: string) => /^[A-Za-z0-9-]{2,40}$/.test(code) && options.registry.byCode ? options.registry.byCode(code) : null;

  async function number(tx: HospitalityTx, institution: string, type: Numbered) {
    const t = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'GRIEVANCE-' + seriesOf[type]);
    return { seq, number: `${t?.registryCode ?? institution}/${seriesOf[type]}/${String(seq).padStart(6, '0')}` };
  }
  // Creates a record or replays the request with the same key (same person, same content); a reused key with other content is refused.
  async function create(tx: HospitalityTx, op: Operation | null, place: Place, type: string, base: Partial<SupportRecord> & { status: string; data: Record<string, unknown> },
    detail: EvidenceInput['detail'], ev: (r: SupportRecord, replayed: boolean) => EvidenceInput) {
    const by = op?.actor.personId ?? 'public';
    if (base.requestKey) {
      const [earlier] = await tx.find('supportRecords', { institution: place.id, requestKey: base.requestKey });
      if (earlier) {
        if (earlier.type !== type || earlier.by !== by || (base.fingerprint && earlier.fingerprint !== base.fingerprint)) throw new Refusal('request_key_reused', 409);
        await tx.append(ev(earlier, true));
        return { record: earlier, replayed: true };
      }
    }
    if (base.openKey && (await tx.find('supportRecords', { institution: place.id, openKey: base.openKey })).length) throw new Refusal(type.replace(/-/g, '_') + '_already_open', 409, detail);
    if (base.dedupeKey && (await tx.find('supportRecords', { institution: place.id, dedupeKey: base.dedupeKey })).length) throw new Refusal(type.replace(/-/g, '_') + '_already_recorded', 409, detail);
    const at = (op?.at ?? clock()).toISOString();
    const n = type in seriesOf ? await number(tx, place.id, type as Numbered) : {};
    const r: SupportRecord = { id: randomUUID(), institution: place.id, jurisdiction: place.jurisdiction, type, ...n, ...base, by, ...(op?.actor.assignment ? { role: op.actor.assignment.role } : {}),
      at, version: 1, history: [entry(by, at, type + ' recorded')], ...(op?.actor.synthetic ? { synthetic: true } : {}) } as SupportRecord;
    if (await tx.insert('supportRecords', r) === 'duplicate') throw new Retry();
    await tx.append(ev(r, false));
    return { record: r, replayed: false };
  }
  async function transition(tx: HospitalityTx, r: SupportRecord, from: string | string[], set: Partial<SupportRecord>, by: string, action: string, unset: string[] = []) {
    const fresh = (await tx.get('supportRecords', r.id))!;
    if (!(Array.isArray(from) ? from : [from]).includes(fresh.status)) throw new Refusal(fresh.type.replace(/-/g, '_') + '_not_' + (Array.isArray(from) ? from[0] : from), 409, facts(fresh));
    const at = clock().toISOString();
    const next = { ...set, version: fresh.version + 1, history: [...fresh.history, entry(by, at, action)] };
    if (!await tx.update('supportRecords', fresh.id, { version: fresh.version, status: fresh.status }, next, unset)) throw new Retry();
    return { ...fresh, ...next } as SupportRecord;
  }
  async function loadRecord(op: Operation, id: unknown, type: string | string[], perms: string[], extra?: Record<string, unknown>) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('supportRecords', id) : null;
    const ok = doc && (Array.isArray(type) ? type : [type]).includes(doc.type) ? doc : null;
    await require(op, perms, ok ? placeOf(ok) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, extra);
    return ok!;
  }
  async function loadCase(op: Operation, id: unknown, check: (c: GrievanceCase, place: Place) => boolean, perms: string[]) {
    const c = typeof id === 'string' && uuidPattern.test(id) ? await store.get('grievances', id) : null;
    if (!c || !check(c, placeOf(c))) await refuse(op, c ? core.reasonFor(op, perms, placeOf(c)) : core.reasonFor(op, perms), 403, c ? placeOf(c) : undefined, c?.id ?? (typeof id === 'string' ? id.slice(0, 64) : undefined));
    return c!;
  }
  async function deskTemple(op: Operation) {
    const { temple, place } = await core.ownTemple(op, [P.route]);
    if ((await moduleOf(temple.id, 'grievances')).state !== 'active') return refuse(op, 'grievances_module_not_active', 409, place, temple.id);
    return { temple, place };
  }
  const publicDenied = async (temple: TempleRecord | null, action: string, reason: string, status: number, record?: string, detail?: EvidenceInput['detail']): Promise<never> => {
    await store.record(g.publicEvent(temple, action, 'denied', clock(), randomUUID(), record, detail, reason));
    throw new AccessError(status, reason);
  };
  const publicGuarded = async <T>(temple: TempleRecord, action: string, record: string | undefined, run: (tx: HospitalityTx) => Promise<T>) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try { return await store.transact(run); } catch (error) {
        if (error instanceof Retry && attempt < 4) continue;
        if (error instanceof Refusal) return publicDenied(temple, action, error.reason, error.status, record, error.detail);
        if (error instanceof Retry) return publicDenied(temple, action, 'concurrent_change_retry', 409, record);
        throw error;
      }
    }
    throw new Retry();
  };

  // ============ M10-01 lost property ============
  async function recordFoundItem(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.found.record');
    const { place } = await deskTemple(op);
    const s = await S(place.id);
    const requestKey = keyOf(body.requestKey), description = prose(body.description, 5, 300), foundAt = prose(body.foundAt, 3, 120)?.replace(/\n/g, ' ');
    const category = typeof body.category === 'string' && itemCategories.some(([k]) => k === body.category) ? body.category : null;
    const foundOn = body.foundOn === undefined || body.foundOn === '' ? istDay(op.at) : validDay(body.foundOn) && body.foundOn <= istDay(op.at) ? body.foundOn : null;
    const storage = prose(body.storage, 3, 120)?.replace(/\n/g, ' '), estimate = body.estimatedRupees === undefined || body.estimatedRupees === '' ? 0 : intOf(body.estimatedRupees);
    const finder = body.finderName === undefined || body.finderName === '' ? undefined : prose(body.finderName, 2, 80)?.replace(/\n/g, ' ') ?? null;
    const invalid = !requestKey ? 'request_key_required' : !description ? 'description_required' : !category ? 'invalid_category' : !foundAt ? 'found_place_required' : !foundOn ? 'invalid_date'
      : !storage ? 'storage_required' : estimate === null ? 'invalid_estimate' : finder === null ? 'invalid_finder_name' : null;
    if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
    const valuable = category === 'jewellery' || estimate! >= s.valuableThresholdRupees;
    const data = { description, category, foundAt, foundOn, storage, estimatedRupees: estimate, valuable, ...(finder ? { finderName: finder } : {}), unclaimedAfter: new Date(Date.parse(foundOn + 'T00:00:00+05:30') + days(s.unclaimedDays)).toISOString().slice(0, 10) };
    return guarded(op, place, place.id, async tx => {
      const r = await create(tx, op, place, 'found-item', { requestKey: requestKey!, fingerprint: fingerprint(data), status: 'stored', data }, {},
        (x, replayed) => event(op, 'allowed', place, x.id, { ...facts(x), category: category!, valuable, ...(replayed ? { replayed } : {}) }));
      return { item: r.record, replayed: r.replayed };
    });
  }
  async function recordLostReport(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.lost.record');
    const { place } = await deskTemple(op);
    const requestKey = keyOf(body.requestKey), description = prose(body.description, 5, 300), lostAt = prose(body.lostAt, 3, 120)?.replace(/\n/g, ' ');
    const category = typeof body.category === 'string' && itemCategories.some(([k]) => k === body.category) ? body.category : null;
    const lostOn = validDay(body.lostOn) && body.lostOn <= istDay(op.at) ? body.lostOn : null;
    const name = prose(body.reporterName, 2, 80)?.replace(/\n/g, ' '), phone = body.reporterPhone === undefined || body.reporterPhone === '' ? undefined : phoneOf(body.reporterPhone);
    const invalid = !requestKey ? 'request_key_required' : !description ? 'description_required' : !category ? 'invalid_category' : !lostAt ? 'lost_place_required' : !lostOn ? 'invalid_date'
      : !name ? 'reporter_name_required' : phone === null ? 'invalid_phone' : !yes(body.consent) ? 'contact_consent_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
    const data = { description, category, lostAt, lostOn, reporterName: name, ...(phone ? { reporterPhone: phone } : {}) };
    return guarded(op, place, place.id, async tx => {
      const r = await create(tx, op, place, 'lost-report', { requestKey: requestKey!, fingerprint: fingerprint(data), status: 'open', data }, {},
        (x, replayed) => event(op, 'allowed', place, x.id, { ...facts(x), category: category!, hasPhone: !!phone, ...(replayed ? { replayed } : {}) }));
      return { report: r.record, replayed: r.replayed };
    });
  }
  async function matchLostReport(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.lost.match');
    const report = await loadRecord(op, body.report, 'lost-report', [P.route]);
    const place = placeOf(report);
    const item = typeof body.item === 'string' && uuidPattern.test(body.item) ? await store.get('supportRecords', body.item) : null;
    if (!item || item.type !== 'found-item' || item.institution !== report.institution) return refuse(op, 'item_not_found', 404, place, report.id, facts(report));
    return guarded(op, place, report.id, async tx => {
      const fresh = (await tx.get('supportRecords', report.id))!;
      if (fresh.status === 'matched' && fresh.data.itemId === item.id) { await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(fresh), item: item.id, replayed: true })); return { report: fresh, replayed: true }; }
      const freshItem = (await tx.get('supportRecords', item.id))!;
      if (freshItem.status !== 'stored') throw new Refusal('item_not_available', 409, { ...facts(freshItem) });
      const done = await transition(tx, fresh, 'open', { status: 'matched', data: { ...fresh.data, itemId: item.id, itemNumber: item.number } }, op.actor.personId, 'matched to ' + item.number);
      if (!await tx.update('supportRecords', item.id, { version: freshItem.version }, { data: { ...freshItem.data, reportId: report.id, reportNumber: report.number }, version: freshItem.version + 1,
        history: [...freshItem.history, entry(op.actor.personId, op.at.toISOString(), 'matched to ' + report.number)] })) throw new Retry();
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), item: item.id, itemNumber: item.number ?? '' }));
      return { report: done, replayed: false };
    });
  }
  // Handover: the claimant describes the item and (GR-9) shows identity; the kind of proof is recorded, never a document number. A valuable
  // item waits for a second help-desk person to release it.
  async function claimItem(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.found.claim');
    const item = await loadRecord(op, body.item, 'found-item', [P.route]);
    const place = placeOf(item), s = await S(item.institution);
    const name = prose(body.claimantName, 2, 80)?.replace(/\n/g, ' '), proof = typeof body.identityKind === 'string' && identityKinds.some(([k]) => k === body.identityKind) ? body.identityKind : null;
    const phone = body.claimantPhone === undefined || body.claimantPhone === '' ? undefined : phoneOf(body.claimantPhone);
    const invalid = !name ? 'claimant_name_required' : !yes(body.descriptionMatched) ? 'description_not_confirmed' : s.claimantIdCheck && (!proof || !yes(body.identityChecked)) ? 'identity_check_required'
      : phone === null ? 'invalid_phone' : null;
    if (invalid) return refuse(op, invalid, 400, place, item.id, { ...facts(item), field: invalid });
    return guarded(op, place, item.id, async tx => {
      const fresh = (await tx.get('supportRecords', item.id))!;
      if (fresh.status !== 'stored') throw new Refusal(fresh.status === 'handed_over' ? 'item_already_handed_over' : 'item_not_available', 409, facts(fresh));
      const twoPerson = fresh.data.valuable && s.valuableTwoPersonHandover;
      const at = op.at.toISOString();
      const claim = { claimantName: name, ...(phone ? { claimantPhone: phone } : {}), identityKind: proof ?? 'not-required', by: op.actor.personId, at };
      const done = await transition(tx, fresh, 'stored', { status: twoPerson ? 'release_pending' : 'handed_over', data: { ...fresh.data, claim, ...(twoPerson ? {} : { handover: { by: op.actor.personId, at } }) } },
        op.actor.personId, twoPerson ? 'claim checked; awaiting a second person' : 'handed over');
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), valuable: !!fresh.data.valuable, twoPerson: !!twoPerson, identityChecked: !!proof }));
      return { item: done };
    });
  }
  async function releaseItem(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.found.release');
    const item = await loadRecord(op, body.item, 'found-item', [P.route, P.decide]);
    const place = placeOf(item);
    if (item.data.claim?.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, item.id, facts(item));
    return guarded(op, place, item.id, async tx => {
      const fresh = (await tx.get('supportRecords', item.id))!;
      if (fresh.data.claim?.by === op.actor.personId) throw new Refusal('self_review_refused', 403, facts(fresh));
      const at = op.at.toISOString();
      const done = await transition(tx, fresh, 'release_pending', { status: 'handed_over', data: { ...fresh.data, handover: { by: op.actor.personId, at, witnessOf: fresh.data.claim.by } } }, op.actor.personId, 'released by a second person');
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), claimedBy: fresh.data.claim.by }));
      return { item: done };
    });
  }
  async function disposeItem(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.found.dispose');
    const item = await loadRecord(op, body.item, 'found-item', [P.route]);
    const place = placeOf(item), today = istDay(op.at);
    const reason = prose(body.reason, 5, 250);
    if (!reason) return refuse(op, 'reason_required', 400, place, item.id, facts(item));
    if (today < item.data.unclaimedAfter) return refuse(op, 'not_yet_unclaimed', 409, place, item.id, { ...facts(item), unclaimedAfter: item.data.unclaimedAfter });
    return guarded(op, place, item.id, async tx => {
      const fresh = (await tx.get('supportRecords', item.id))!;
      const done = await transition(tx, fresh, 'stored', { status: 'disposed', data: { ...fresh.data, disposal: { by: op.actor.personId, at: op.at.toISOString(), reason } } }, op.actor.personId, 'disposed as unclaimed');
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), unclaimedAfter: fresh.data.unclaimedAfter }));
      return { item: done };
    });
  }

  // ============ M10-01 lost persons ============
  async function reportMissing(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.missing.report');
    const { place } = await deskTemple(op);
    const requestKey = keyOf(body.requestKey), kindRow = personKinds.find(([k]) => k === body.kind);
    const name = prose(body.name, 1, 80)?.replace(/\n/g, ' '), age = body.ageYears === undefined || body.ageYears === '' ? undefined : intOf(body.ageYears);
    const description = prose(body.description, 5, 400), lastSeenAt = prose(body.lastSeenAt, 3, 120)?.replace(/\n/g, ' ');
    const reporter = prose(body.reporterName, 2, 80)?.replace(/\n/g, ' '), phone = phoneOf(body.reporterPhone);
    const invalid = !requestKey ? 'request_key_required' : !kindRow ? 'invalid_kind' : !name ? 'name_required' : age === null || (age !== undefined && age > 120) ? 'invalid_age' : !description ? 'description_required'
      : !lastSeenAt ? 'last_seen_place_required' : !reporter ? 'reporter_name_required' : !phone ? 'invalid_phone' : !yes(body.consent) ? 'contact_consent_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
    const data = { kind: kindRow![0], name, ...(age !== undefined ? { ageYears: age } : {}), description, lastSeenAt, reporterName: reporter, reporterPhone: phone };
    return guarded(op, place, place.id, async tx => {
      const r = await create(tx, op, place, 'missing', { requestKey: requestKey!, fingerprint: fingerprint(data), status: 'open', restricted: kindRow![2], data }, {},
        (x, replayed) => event(op, 'allowed', place, x.id, { ...facts(x), kind: kindRow![0], restricted: kindRow![2], ...(replayed ? { replayed } : {}) }));
      return { report: r.record, replayed: r.replayed };
    });
  }
  async function missingFound(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.missing.found');
    const r = await loadRecord(op, body.record, 'missing', [P.route]);
    const place = placeOf(r), foundAt = prose(body.foundAt, 3, 120)?.replace(/\n/g, ' ');
    if (!foundAt) return refuse(op, 'found_place_required', 400, place, r.id, facts(r));
    return guarded(op, place, r.id, async tx => {
      const fresh = (await tx.get('supportRecords', r.id))!;
      const done = await transition(tx, fresh, 'open', { status: 'found', data: { ...fresh.data, found: { by: op.actor.personId, at: op.at.toISOString(), foundAt } } }, op.actor.personId, 'found');
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), minutesOpen: Math.round((op.at.getTime() - Date.parse(fresh.at)) / 60_000) }));
      return { report: done };
    });
  }
  // Reunion: the guardian or relative is checked (GR-10) and, for children and vulnerable people, a second help-desk person hands over.
  async function reunite(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.missing.reunite');
    const r = await loadRecord(op, body.record, 'missing', [P.route]);
    const place = placeOf(r), s = await S(r.institution);
    const guardian = prose(body.guardianName, 2, 80)?.replace(/\n/g, ' '), relation = prose(body.relation, 2, 40)?.replace(/\n/g, ' ');
    const proof = typeof body.identityKind === 'string' && identityKinds.some(([k]) => k === body.identityKind) ? body.identityKind : null;
    const invalid = !guardian ? 'guardian_name_required' : !relation ? 'relation_required' : s.guardianIdCheck && (!proof || !yes(body.identityChecked)) ? 'identity_check_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, r.id, { ...facts(r), field: invalid });
    if (r.restricted && r.data.found?.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, r.id, facts(r));
    return guarded(op, place, r.id, async tx => {
      const fresh = (await tx.get('supportRecords', r.id))!;
      const done = await transition(tx, fresh, 'found', { status: 'reunited', data: { ...fresh.data, reunion: { by: op.actor.personId, at: op.at.toISOString(), guardianName: guardian, relation, identityKind: proof ?? 'not-required' } } },
        op.actor.personId, 'reunited');
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), restricted: !!fresh.restricted, secondPerson: fresh.data.found?.by !== op.actor.personId }));
      return { report: done };
    });
  }
  async function closeMissing(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.missing.close');
    const r = await loadRecord(op, body.record, 'missing', [P.route]);
    const place = placeOf(r), reason = prose(body.reason, 5, 250);
    if (!reason) return refuse(op, 'reason_required', 400, place, r.id, facts(r));
    return guarded(op, place, r.id, async tx => {
      const fresh = (await tx.get('supportRecords', r.id))!;
      const done = await transition(tx, fresh, ['open', 'found'], { status: 'closed', data: { ...fresh.data, closure: { by: op.actor.personId, at: op.at.toISOString(), reason } } }, op.actor.personId, 'closed');
      await tx.append(event(op, 'allowed', place, fresh.id, facts(done)));
      return { report: done };
    });
  }

  // ============ M10-02 attachments ============
  async function addAttachment(tx: HospitalityTx, c: GrievanceCase, f: { name: string; content: Buffer; type: string }, by: { op: Operation | null; requestKey: string; channel: string }) {
    const s = await S(c.institution);
    const fresh = (await tx.get('grievances', c.id))!;
    if (fresh.status === 'resolved') throw new Refusal('case_resolved', 409, caseFacts(fresh));
    const existing = await tx.find('supportRecords', { institution: c.institution, caseId: c.id, type: 'attachment' });
    const same = existing.find(x => x.requestKey === by.requestKey);
    if (same) return { attachment: same, replayed: true };
    if (existing.length >= s.maxAttachmentsPerCase) throw new Refusal('too_many_attachments', 409, { ...caseFacts(c), limit: s.maxAttachmentsPerCase });
    const at = (by.op?.at ?? clock()).toISOString(), person = by.op?.actor.personId ?? 'public';
    const r: SupportRecord = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, type: 'attachment', caseId: c.id, requestKey: by.requestKey, status: 'stored', restricted: true,
      data: { name: f.name, contentType: f.type, sizeBytes: f.content.length, sha256: digest(f.content.toString('base64')), content: f.content.toString('base64'), channel: by.channel },
      by: person, ...(by.op?.actor.assignment ? { role: by.op.actor.assignment.role } : {}), at, version: 1, history: [entry(person, at, 'attached')], ...(by.op?.actor.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('supportRecords', r) === 'duplicate') throw new Retry();
    return { attachment: r, replayed: false };
  }
  async function fileOf(institution: string, body: Record<string, unknown>) {
    const s = await S(institution);
    const name = typeof body.name === 'string' ? body.name.normalize('NFC').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 80) : '';
    const raw = typeof body.content === 'string' && /^[A-Za-z0-9+/=\s]+$/.test(body.content) ? Buffer.from(body.content, 'base64') : null;
    const type = raw ? sniff(raw) : null;
    const invalid = !name ? 'attachment_name_required' : !raw || !raw.length ? 'attachment_required' : raw.length > s.maxAttachmentKb * 1024 ? 'attachment_too_large'
      : !type || !s.attachmentTypes.includes(type) ? 'attachment_type_not_allowed' : null;
    return { invalid, file: { name, content: raw!, type: type! } };
  }
  async function attachForDevotee(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.attachment.add');
    const c = await loadCase(op, body.case, (x, place) => isRoute(op, place) || isAssignee(op, x), [P.route, P.resolve]);
    const place = placeOf(c), requestKey = keyOf(body.requestKey);
    const { invalid, file } = await fileOf(c.institution, body);
    const bad = !requestKey ? 'request_key_required' : invalid;
    if (bad) return refuse(op, bad, 400, place, c.id, { ...caseFacts(c), field: bad });
    return guarded(op, place, c.id, async tx => {
      const r = await addAttachment(tx, c, file, { op, requestKey: requestKey!, channel: 'staff' });
      await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), attachment: r.attachment.id, contentType: r.attachment.data.contentType, sizeBytes: r.attachment.data.sizeBytes, ...(r.replayed ? { replayed: true } : {}) }));
      return { attachment: strip(r.attachment), replayed: r.replayed };
    });
  }
  async function attachPublic(code: string, body: Record<string, unknown>) {
    const action = 'grievance.attachment.add';
    const { c, temple, at, correlation } = await g.authenticate(code, body, action);
    const requestKey = keyOf(body.requestKey);
    const { invalid, file } = await fileOf(c.institution, body);
    const bad = !requestKey ? 'request_key_required' : invalid;
    if (bad) return publicDenied(temple, action, bad, 400, c.id, { ...caseFacts(c), field: bad });
    return publicGuarded(temple, action, c.id, async tx => {
      const r = await addAttachment(tx, c, file, { op: null, requestKey: requestKey!, channel: 'public-web' });
      await tx.append(g.publicEvent(temple, action, 'allowed', at, correlation, c.id, { ...caseFacts(c), attachment: r.attachment.id, contentType: file.type, sizeBytes: file.content.length, ...(r.replayed ? { replayed: true } : {}) }));
      return { attached: true, name: r.attachment.data.name, replayed: r.replayed };
    });
  }
  const strip = (r: SupportRecord) => { const { content: _c, ...data } = r.data; return { ...r, data }; };
  // Opening an attachment: the help desk and the case's own officer only; each opening is evidenced.
  async function attachmentContent(session: string, id: string) {
    const op = await operation(session, 'grievance.attachment.open');
    const a = typeof id === 'string' && uuidPattern.test(id) ? await store.get('supportRecords', id) : null;
    const c = a && a.type === 'attachment' ? await store.get('grievances', a.caseId!) : null;
    if (!a || !c || !(isRoute(op, placeOf(c)) || isAssignee(op, c))) {
      await refuse(op, c ? core.reasonFor(op, [P.route, P.resolve], placeOf(c)) : core.reasonFor(op, [P.route, P.resolve]), 403, c ? placeOf(c) : undefined, a?.id ?? (typeof id === 'string' ? id.slice(0, 64) : undefined));
    }
    await store.record(event(op, 'allowed', placeOf(c!), c!.id, { ...caseFacts(c!), attachment: a!.id, contentType: a!.data.contentType }));
    return { name: a!.data.name as string, contentType: a!.data.contentType as string, content: Buffer.from(a!.data.content, 'base64') };
  }

  // ============ M10-02 appeals and reopening ============
  async function appeal(tx: HospitalityTx, c0: GrievanceCase, reason: string, by: { personId: string; role?: string; channel: string; synthetic?: boolean }, requestKey: string, now: Date) {
    const s = await S(c0.institution);
    const [earlier] = await tx.find('supportRecords', { institution: c0.institution, requestKey });
    if (earlier) { if (earlier.type !== 'appeal' || earlier.caseId !== c0.id) throw new Refusal('request_key_reused', 409); return { appeal: earlier, case: (await tx.get('grievances', c0.id))!, replayed: true }; }
    const c = (await tx.get('grievances', c0.id))!;
    if (c.status !== 'resolved' || !c.resolution) throw new Refusal('case_not_resolved', 409, caseFacts(c));
    if ((c.appeals ?? 0) >= s.maxAppeals) throw new Refusal('appeal_limit_reached', 409, { ...caseFacts(c), maxAppeals: s.maxAppeals });
    if (now.getTime() - Date.parse(c.resolution.at) > days(s.appealWindowDays)) throw new Refusal('appeal_window_closed', 409, { ...caseFacts(c), appealWindowDays: s.appealWindowDays });
    const at = now.toISOString();
    const n = await number(tx, c.institution, 'appeal');
    const officer = c.resolution.by;
    const r: SupportRecord = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, type: 'appeal', caseId: c.id, requestKey, ...n, status: 'lodged',
      data: { reason, channel: by.channel, previousOfficer: officer, previousResponse: c.response ?? null, previousResolution: c.resolution }, by: by.personId, ...(by.role ? { role: by.role } : {}), at, version: 1,
      history: [entry(by.personId, at, 'appeal lodged')], ...(by.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('supportRecords', r) === 'duplicate') throw new Retry();
    const set = { status: 'new' as const, reopenedAt: at, appeals: (c.appeals ?? 0) + 1, excludedOfficers: s.appealToDifferentOfficer ? [...new Set([...(c.excludedOfficers ?? []), officer])] : (c.excludedOfficers ?? []),
      responseDueAt: new Date(now.getTime() + G.responseHours[c.priority] * 3_600_000).toISOString(),
      previousAssignees: c.assignee ? [...c.previousAssignees, { ...c.assignee, until: at }] : c.previousAssignees, version: c.version + 1,
      history: [...c.history, entry(by.personId, at, 'reopened on appeal', { appeal: n.number })] };
    if (!await tx.update('grievances', c.id, { version: c.version, status: 'resolved' }, set, ['response', 'resolution', 'assignee', 'triage'])) throw new Retry();
    return { appeal: r, case: { ...c, ...set }, replayed: false };
  }
  async function appealPublic(code: string, body: Record<string, unknown>) {
    const action = 'grievance.case.appeal';
    const { c, temple, at, correlation } = await g.authenticate(code, body, action);
    const reason = prose(body.reason, 10, 1000), requestKey = keyOf(body.requestKey);
    if (!reason || !requestKey) return publicDenied(temple, action, !requestKey ? 'request_key_required' : 'reason_required', 400, c.id, caseFacts(c));
    return publicGuarded(temple, action, c.id, async tx => {
      const r = await appeal(tx, c, reason, { personId: 'public', channel: 'public-web' }, requestKey, at);
      await tx.append(g.publicEvent(temple, action, 'allowed', at, correlation, c.id, { ...caseFacts(c), appeal: r.appeal.number ?? '', appeals: r.case.appeals ?? 0, ...(r.replayed ? { replayed: true } : {}) }));
      return { appeal: r.appeal.number, status: publicStatus(r.case.status), responseDueAt: r.case.responseDueAt, replayed: r.replayed };
    });
  }
  async function appealForDevotee(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.case.appeal');
    const c = await loadCase(op, body.case, (_x, place) => isRoute(op, place), [P.route]);
    const place = placeOf(c), reason = prose(body.reason, 10, 1000), requestKey = keyOf(body.requestKey);
    if (!reason || !requestKey) return refuse(op, !requestKey ? 'request_key_required' : 'reason_required', 400, place, c.id, caseFacts(c));
    return guarded(op, place, c.id, async tx => {
      const r = await appeal(tx, c, reason, { personId: op.actor.personId, role: op.actor.assignment!.role, channel: 'help-desk', synthetic: op.actor.synthetic }, requestKey, op.at);
      await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), appeal: r.appeal.number ?? '', appeals: r.case.appeals ?? 0, ...(r.replayed ? { replayed: true } : {}) }));
      return { appeal: r.appeal, case: r.case, replayed: r.replayed };
    });
  }

  // ============ M10-02 feedback ============
  async function feedbackPublic(code: string, body: Record<string, unknown>) {
    const action = 'grievance.case.feedback';
    const { c, temple, at, correlation } = await g.authenticate(code, body, action);
    const s = await S(c.institution);
    const rating = intOf(body.rating), comment = body.comment === undefined || body.comment === '' ? undefined : prose(body.comment, 2, 500);
    const invalid = rating === null || rating < 1 || rating > 5 ? 'invalid_rating' : comment === null ? 'invalid_comment' : c.status !== 'resolved' || !c.resolution ? 'case_not_resolved'
      : at.getTime() - Date.parse(c.resolution.at) > days(s.feedbackWindowDays) ? 'feedback_window_closed' : null;
    if (invalid) return publicDenied(temple, action, invalid, invalid.startsWith('invalid') ? 400 : 409, c.id, caseFacts(c));
    const place = { id: c.institution, jurisdiction: c.jurisdiction } as Place;
    return publicGuarded(temple, action, c.id, async tx => {
      const r = await create(tx, null, place, 'feedback', { caseId: c.id, dedupeKey: 'feedback|' + c.id + '|' + (c.appeals ?? 0), status: 'given', data: { rating, ...(comment ? { comment } : {}), caseNumber: c.number, outcome: c.resolution!.outcome } },
        caseFacts(c), x => g.publicEvent(temple, action, 'allowed', at, correlation, c.id, { ...caseFacts(c), feedback: x.id, rating: rating!, hasComment: !!comment }));
      return { thanks: true, rating: r.record.data.rating };
    });
  }

  // ============ M10-02 exports (metadata only; approved by a second person with oversight) ============
  async function requestExport(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.export.request');
    const { temple, place } = await core.ownTemple(op, [P.route]);
    const s = await S(temple.id);
    const requestKey = keyOf(body.requestKey), from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : null;
    const invalid = !requestKey ? 'request_key_required' : !from || !to || from > to ? 'invalid_period' : null;
    if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
    return guarded(op, place, temple.id, async tx => {
      const r = await create(tx, op, place, 'export', { requestKey: requestKey!, fingerprint: fingerprint({ from, to }), status: s.exportApproval ? 'requested' : 'approved',
        data: { from, to, includesText: s.exportIncludesText, ...(s.exportApproval ? {} : { approval: { by: 'rule GR-14 (no approval needed)', at: op.at.toISOString() } }) } }, {},
        (x, replayed) => event(op, 'allowed', place, x.id, { ...facts(x), from: from!, to: to!, needsApproval: s.exportApproval, ...(replayed ? { replayed } : {}) }));
      return { export: r.record, replayed: r.replayed };
    });
  }
  async function decideExport(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.export.decide');
    const x = await loadRecord(op, body.export, 'export', P.oversight, readAs(op));
    const place = placeOf(x), decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = prose(body.reason, 5, 250);
    if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, x.id, facts(x));
    if (x.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, x.id, facts(x));
    return guarded(op, place, x.id, async tx => {
      const fresh = (await tx.get('supportRecords', x.id))!;
      const done = await transition(tx, fresh, 'requested', { status: decision === 'approve' ? 'approved' : 'rejected', data: { ...fresh.data, approval: { by: op.actor.personId, role: op.actor.assignment!.role, at: op.at.toISOString(), decision, reason } } },
        op.actor.personId, decision === 'approve' ? 'approved' : 'rejected');
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), requestedBy: fresh.by }));
      return { export: done };
    });
  }
  async function exportFile(session: string, id: string) {
    const op = await operation(session, 'grievance.export.download');
    const x = await loadRecord(op, id, 'export', [P.route, ...P.oversight], readAs(op));
    const place = placeOf(x);
    if (x.status !== 'approved') return refuse(op, 'export_not_approved', 409, place, x.id, facts(x));
    const cases = (await store.find('grievances', { institution: x.institution }, 50000)).filter(c => istDay(new Date(c.receivedAt)) >= x.data.from && istDay(new Date(c.receivedAt)) <= x.data.to).sort((a, b) => a.seq - b.seq);
    const cell = (v: unknown) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const head = ['reference', 'category', 'priority', 'channel', 'language', 'status', 'received_at', 'response_due_at', 'responded_at', 'resolved_at', 'outcome', 'appeals', ...(x.data.includesText ? ['complaint'] : [])];
    const rows = cases.map(c => [c.number, c.category, c.priority, c.channel, c.language, c.status, c.receivedAt, c.responseDueAt, c.response?.at ?? '', c.resolution?.at ?? '', c.resolution?.outcome ?? '', c.appeals ?? 0,
      ...(x.data.includesText ? [c.description] : [])].map(cell).join(','));
    await store.transact(async tx => {
      const fresh = (await tx.get('supportRecords', x.id))!;
      await tx.update('supportRecords', x.id, { version: fresh.version }, { data: { ...fresh.data, downloads: (fresh.data.downloads ?? 0) + 1 }, version: fresh.version + 1 });
      await tx.append(event(op, 'allowed', place, x.id, { ...facts(x), rows: rows.length, includesText: !!x.data.includesText }));
    });
    return { name: `grievances-${x.data.from}-${x.data.to}.csv`, contentType: 'text/csv; charset=utf-8', content: Buffer.from([head.join(','), ...rows].join('\n') + '\n') };
  }

  // ============ M10-02 abuse controls on the public page ============
  // Runs before a public submission: an active block, the hourly limit and the duplicate window, all per keyed source hash. A retried
  // submission (same request key) passes through so that the case service can replay it.
  async function guardPublicIntake(code: string, body: Record<string, unknown>, ctx: { address: string }) {
    const temple = await templeByCode(code);
    const requestKey = keyOf(body.requestKey);
    if (!temple || !requestKey || (await moduleOf(temple.id, 'grievances')).state !== 'active') return;
    // A form the case service will reject anyway (language, category, length) is not counted against the devotee's allowance.
    const description = prose(body.description, G.text.minimum, G.text.maximum);
    if ((body.language !== 'kn' && body.language !== 'en') || !G.categories.some(([c]) => c === body.category) || !description) return;
    const action = 'grievance.case.submit', at = clock(), s = await S(temple.id);
    const source = sourceOf(temple.id, ctx.address || 'unknown');
    const textDigest = digest(temple.id + '|' + String(body.category) + '|' + description.replace(/\s+/g, ' ').toLowerCase()).slice(0, 32);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction } as Place;
    const detail = { sourceDigest: source.slice(0, 12) };
    const windowMs = Math.max(1, s.duplicateWindowHours) * 3_600_000;
    await publicGuarded(temple, action, undefined, async tx => {
      if ((await tx.find('supportRecords', { institution: temple.id, dedupeKey: 'intake|' + requestKey })).length) return;
      const blocked = (await tx.find('supportRecords', { institution: temple.id, openKey: 'block|' + source }))[0];
      if (blocked?.status === 'active') throw new Refusal('source_blocked', 403, detail);
      // One window document per source: every screening of that source updates it, so concurrent submissions conflict and are retried
      // instead of all passing the limit at once.
      const [win] = await tx.find('supportRecords', { institution: temple.id, dedupeKey: 'window|' + source });
      const recent = ((win?.data.recent ?? []) as { at: string; textDigest: string }[]).filter(x => at.getTime() - Date.parse(x.at) < Math.max(windowMs, 3_600_000));
      if (recent.filter(x => at.getTime() - Date.parse(x.at) < 3_600_000).length >= s.maxPublicPerHour) throw new Refusal('too_many_complaints', 429, { ...detail, limit: s.maxPublicPerHour });
      if (recent.some(x => x.textDigest === textDigest && at.getTime() - Date.parse(x.at) < windowMs)) throw new Refusal('duplicate_complaint', 409, detail);
      const next = [...recent, { at: at.toISOString(), textDigest }];
      if (win) { if (!await tx.update('supportRecords', win.id, { version: win.version }, { data: { source, recent: next }, version: win.version + 1 })) throw new Retry(); }
      else if (await tx.insert('supportRecords', { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, type: 'source-window', dedupeKey: 'window|' + source, status: 'open',
        data: { source, recent: next }, by: 'public', at: at.toISOString(), version: 1, history: [] }) === 'duplicate') throw new Retry();
      await create(tx, null, place, 'intake', { requestKey, dedupeKey: 'intake|' + requestKey, status: 'received', data: { source, textDigest } }, {},
        x => g.publicEvent(temple, 'grievance.intake.screen', 'allowed', at, randomUUID(), x.id, detail));
    });
  }
  async function proposeBlock(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.block.propose');
    const c = await loadCase(op, body.case, (_x, place) => isRoute(op, place), [P.route]);
    const place = placeOf(c), s = await S(c.institution), reason = prose(body.reason, 10, 250), requestKey = keyOf(body.requestKey);
    if (!reason || !requestKey) return refuse(op, !requestKey ? 'request_key_required' : 'reason_required', 400, place, c.id, caseFacts(c));
    const [intake] = await store.find('supportRecords', { institution: c.institution, dedupeKey: 'intake|' + c.requestKey }, 1);
    if (!intake || c.channel !== 'public-web') return refuse(op, 'no_public_source', 409, place, c.id, caseFacts(c));
    const source = intake.data.source as string;
    return guarded(op, place, c.id, async tx => {
      const r = await create(tx, op, place, 'block', { requestKey: requestKey!, fingerprint: fingerprint({ case: c.id }), caseId: c.id, openKey: 'block|' + source, status: s.blockNeedsSecondPerson ? 'proposed' : 'active',
        data: { source, sourceDigest: source.slice(0, 12), reason, caseNumber: c.number } }, { ...caseFacts(c), sourceDigest: source.slice(0, 12) },
        (x, replayed) => event(op, 'allowed', place, x.id, { ...facts(x), ...caseFacts(c), sourceDigest: source.slice(0, 12), ...(replayed ? { replayed } : {}) }));
      return { block: hideSource(r.record), replayed: r.replayed };
    });
  }
  const hideSource = (r: SupportRecord) => { const { source: _s, ...data } = r.data; return { ...r, data }; };
  async function decideBlock(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.block.decide');
    const b = await loadRecord(op, body.block, 'block', [P.route, P.decide]);
    const place = placeOf(b), decision = body.decision === 'approve' || body.decision === 'reject' || body.decision === 'lift' ? body.decision : null, reason = prose(body.reason, 5, 250);
    if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, b.id, facts(b));
    if (decision !== 'lift' && b.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, b.id, facts(b));
    return guarded(op, place, b.id, async tx => {
      const fresh = (await tx.get('supportRecords', b.id))!;
      const done = await transition(tx, fresh, decision === 'lift' ? 'active' : 'proposed', { status: decision === 'approve' ? 'active' : decision === 'reject' ? 'rejected' : 'lifted',
        data: { ...fresh.data, [decision]: { by: op.actor.personId, at: op.at.toISOString(), reason } } }, op.actor.personId, decision, decision === 'approve' ? [] : ['openKey']);
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), proposedBy: fresh.by, sourceDigest: fresh.data.sourceDigest }));
      return { block: hideSource(done) };
    });
  }

  // ============ M10-03 one-time codes (status, recovery) and the simulated helpline ============
  async function issueChallenge(tx: HospitalityTx, c: GrievanceCase, purpose: string, at: Date, by: string) {
    const s = await S(c.institution);
    const today = istDay(at);
    const prior = (await tx.find('supportRecords', { institution: c.institution, caseId: c.id, type: 'challenge' })).filter(x => istDay(new Date(x.at)) === today);
    if (prior.length >= s.otpPerDay) throw new Refusal('too_many_codes', 429, { ...caseFacts(c), limit: s.otpPerDay });
    const phone = c.devotee.contact?.kind === 'phone' ? c.devotee.contact.value : null;
    const id = randomUUID(), code = String(randomInt(0, 10 ** s.otpDigits)).padStart(s.otpDigits, '0');
    const r: SupportRecord = { id, institution: c.institution, jurisdiction: c.jurisdiction, type: 'challenge', caseId: c.id, status: phone ? 'issued' : 'no_phone',
      data: { purpose, codeDigest: codeDigestOf(id, code), expiresAt: new Date(at.getTime() + minutes(s.otpMinutes)).toISOString(), attempts: 0, maxAttempts: s.otpMaxAttempts, ...(phone ? { sentTo: mask(phone) } : {}) },
      by, at: at.toISOString(), version: 1, history: [entry(by, at.toISOString(), 'code ' + (phone ? 'issued' : 'not sent: no mobile on the case'))] };
    if (await tx.insert('supportRecords', r) === 'duplicate') throw new Retry();
    return { challenge: r, code, phone };
  }
  async function sms(c: GrievanceCase, key: string, phone: string, body: string) {
    if (!options.ritualDelivery) throw new AccessError(503, 'sms_unavailable');
    await options.ritualDelivery.send({ key, recipient: phone, channel: 'sms', title: c.templeName, body, institution: c.institution });
  }
  const codeText = (c: GrievanceCase, code: string, mins: number) => `${c.templeName}: your one-time code for complaint ${c.number} is ${code}. It expires in ${mins} minutes. Do not share it with anyone.`;
  async function caseByReference(code: string | undefined, reference: unknown) {
    const ref = typeof reference === 'string' ? reference.trim().toUpperCase().replace(/\s+/g, '') : '';
    const m = referencePattern.exec(ref);
    const temple = m ? await templeByCode(m[1]) : null;
    if (!m || !temple || (code && temple.registryCode !== code)) return { temple: code ? await templeByCode(code) : null, c: null };
    const [c] = await store.find('grievances', { institution: temple.id, number: ref }, 1);
    return { temple, c: c ?? null };
  }
  // Public: ask for a code by reference. The answer is the same whether or not the case has a mobile number (only the daily limit differs).
  async function requestCode(code: string, body: Record<string, unknown>) {
    const action = 'grievance.challenge.request', at = clock(), correlation = randomUUID();
    const purpose = body.purpose === 'status' || body.purpose === 'recovery' ? body.purpose : null;
    const { temple, c } = await caseByReference(code, body.reference);
    if (!purpose || !temple) return publicDenied(temple, action, !purpose ? 'invalid_purpose' : 'not_found', !purpose ? 400 : 404);
    const generic = { sent: true, message: 'If this complaint has a mobile number, a one-time code has been sent to it.' };
    if (!c) { await store.record(g.publicEvent(temple, action, 'denied', at, correlation, undefined, { purpose }, 'not_found')); return generic; }
    const issued = await publicGuarded(temple, action, c.id, async tx => {
      const r = await issueChallenge(tx, c, purpose, at, 'public');
      await tx.append(g.publicEvent(temple, action, 'allowed', at, correlation, c.id, { ...caseFacts(c), purpose, codeSent: !!r.phone }));
      return r;
    });
    if (issued.phone) await sms(c, issued.challenge.id, issued.phone, codeText(c, issued.code, (await S(c.institution)).otpMinutes)).catch(() => markChallenge(issued.challenge.id, 'send_failed'));
    return generic;
  }
  async function markChallenge(id: string, status: string) {
    await store.transact(async tx => { const x = await tx.get('supportRecords', id); if (x) await tx.update('supportRecords', id, { version: x.version }, { status, version: x.version + 1 }); }).catch(() => null);
  }
  // Checks a code against the newest live challenge of the case for the purpose: one use, expiry, attempt limit. Returns the case or refuses.
  async function checkChallenge(c: GrievanceCase, purposes: string[], given: unknown, at: Date) {
    const s = await S(c.institution);
    const entered = typeof given === 'string' ? given.trim() : '';
    const live = (await store.find('supportRecords', { institution: c.institution, caseId: c.id, type: 'challenge', status: 'issued' }, 200)).filter(x => purposes.includes(x.data.purpose)).sort((a, b) => b.at.localeCompare(a.at))[0];
    if (!live) throw new Refusal('code_invalid', 404, caseFacts(c));
    if (Date.parse(live.data.expiresAt) <= at.getTime()) { await markChallenge(live.id, 'expired'); throw new Refusal('code_expired', 410, caseFacts(c)); }
    const ok = new RegExp(`^\\d{${s.otpDigits}}$`).test(entered) && timingSafeEqual(Buffer.from(codeDigestOf(live.id, entered)), Buffer.from(live.data.codeDigest));
    const result = await store.transact(async tx => {
      const fresh = (await tx.get('supportRecords', live.id))!;
      if (fresh.status !== 'issued') return 'used' as const;
      const attempts = fresh.data.attempts + 1;
      const status = ok ? 'used' : attempts >= fresh.data.maxAttempts ? 'exhausted' : 'issued';
      if (!await tx.update('supportRecords', fresh.id, { version: fresh.version, status: 'issued' }, { status, data: { ...fresh.data, attempts }, version: fresh.version + 1,
        history: [...fresh.history, entry('public', at.toISOString(), ok ? 'code used' : 'wrong code' + (status === 'exhausted' ? ' (no attempts left)' : ''))] })) throw new Retry();
      return ok ? 'ok' as const : status === 'exhausted' ? 'exhausted' as const : 'wrong' as const;
    });
    if (result !== 'ok') throw new Refusal(result === 'exhausted' ? 'code_attempts_exhausted' : 'code_invalid', result === 'exhausted' ? 429 : 404, { ...caseFacts(c), attempts: live.data.attempts + 1 });
    return live;
  }
  async function verifyCode(code: string, body: Record<string, unknown>) {
    const action = 'grievance.challenge.verify', at = clock(), correlation = randomUUID();
    const purpose = body.purpose === 'status' || body.purpose === 'recovery' ? body.purpose : null;
    const { temple, c } = await caseByReference(code, body.reference);
    if (!purpose || !temple || !c) return publicDenied(temple, action, !purpose ? 'invalid_purpose' : 'code_invalid', !purpose ? 400 : 404);
    try { await checkChallenge(c, [purpose], body.code, at); } catch (error) {
      if (error instanceof Refusal) return publicDenied(temple, action, error.reason, error.status, c.id, { ...caseFacts(c), purpose, ...(error.detail ?? {}) });
      throw error;
    }
    await store.record(g.publicEvent(temple, action, 'allowed', at, correlation, c.id, { ...caseFacts(c), purpose }));
    if (purpose === 'status') return g.publicView(c);
    await sendAccessCode(c, 'recovery|' + correlation);
    return { sent: true, message: 'Your access code has been sent again by SMS to the number on the complaint.' };
  }
  async function sendAccessCode(c: GrievanceCase, key: string) {
    const phone = c.devotee.contact?.kind === 'phone' ? c.devotee.contact.value : null;
    if (!phone) throw new AccessError(409, 'no_phone_on_case');
    await sms(c, key, phone, `${c.templeName}: the access code for complaint ${c.number} is ${g.accessCode(c.id)}. Keep it private; the temple never asks for it on a call.`);
  }
  // M10-04 assisted recovery: the help desk asks for a code to the devotee's number; the devotee reads it out; the access code then goes by SMS.
  async function assistedRecovery(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.recovery.request');
    const c = await loadCase(op, body.case, (_x, place) => isRoute(op, place), [P.route]);
    const place = placeOf(c), s = await S(c.institution);
    if (c.devotee.contact?.kind !== 'phone') return refuse(op, 'no_phone_on_case', 409, place, c.id, caseFacts(c));
    if (!s.recoveryNeedsOtp) {
      await sendAccessCode(c, 'assisted|' + randomUUID());
      await store.record(event(op, 'allowed', place, c.id, { ...caseFacts(c), codeStep: false, resent: true }));
      return { resent: true, needsCode: false };
    }
    const issued = await guarded(op, place, c.id, async tx => {
      const r = await issueChallenge(tx, c, 'assisted-recovery', op.at, op.actor.personId);
      await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), codeStep: true, codeSent: !!r.phone }));
      return r;
    });
    await sms(c, issued.challenge.id, issued.phone!, codeText(c, issued.code, s.otpMinutes) + ' Read it to the temple help desk only if you are at the desk now.');
    return { resent: false, needsCode: true, sentTo: mask(issued.phone!) };
  }
  async function assistedRecoveryVerify(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.recovery.verify');
    const c = await loadCase(op, body.case, (_x, place) => isRoute(op, place), [P.route]);
    const place = placeOf(c);
    try { await checkChallenge(c, ['assisted-recovery'], body.code, op.at); } catch (error) {
      if (error instanceof Refusal) return refuse(op, error.reason, error.status, place, c.id, { ...caseFacts(c), ...(error.detail ?? {}) });
      throw error;
    }
    await sendAccessCode(c, 'assisted|' + randomUUID());
    await store.record(event(op, 'allowed', place, c.id, { ...caseFacts(c), resent: true }));
    return { resent: true };
  }
  // Simulated helpline/IVR (development and tests only): keypad input in, spoken prompts out (Kannada and English).
  async function ivr(code: string, body: Record<string, unknown>) {
    const action = 'grievance.ivr.call', at = clock(), correlation = randomUUID();
    const temple = await templeByCode(code);
    if (options.production || !temple) return publicDenied(temple, action, options.production ? 'ivr_simulator_disabled' : 'temple_not_found', 404);
    const caller = phoneOf(body.caller), input = typeof body.input === 'string' ? body.input.replace(/\s+/g, '') : '';
    const say = (en: string, kn: string, extra: Record<string, unknown> = {}) => ({ simulated: true, prompt: { en, kn }, ...extra });
    const note = (option: string, outcome: EvidenceInput['outcome'] = 'allowed', record?: string, reason?: string) =>
      store.record(g.publicEvent(temple, action, outcome, at, correlation, record, { option, channel: 'ivr-simulated' }, reason));
    if (!caller) { await note('none', 'denied', undefined, 'caller_number_withheld'); return say('We cannot identify your number. Please call the help desk during office hours.', 'ನಿಮ್ಮ ಸಂಖ್ಯೆ ಗುರುತಿಸಲಾಗಲಿಲ್ಲ. ಕಚೇರಿ ಸಮಯದಲ್ಲಿ ಸಹಾಯ ಕೇಂದ್ರಕ್ಕೆ ಕರೆ ಮಾಡಿ.'); }
    const menu = say('Welcome to the temple helpline. For the status of a complaint press 1, then star, then the six-digit complaint number and hash. To ask the help desk to call you back press 2 and hash.',
      'ದೇವಸ್ಥಾನದ ಸಹಾಯವಾಣಿಗೆ ಸ್ವಾಗತ. ದೂರಿನ ಸ್ಥಿತಿಗಾಗಿ 1, ನಂತರ ನಕ್ಷತ್ರ, ಆರು ಅಂಕಿಯ ದೂರು ಸಂಖ್ಯೆ ಮತ್ತು ಹ್ಯಾಶ್ ಒತ್ತಿರಿ. ಸಹಾಯ ಕೇಂದ್ರದಿಂದ ಮರಳಿ ಕರೆಗಾಗಿ 2 ಮತ್ತು ಹ್ಯಾಶ್ ಒತ್ತಿರಿ.');
    if (!input) { await note('menu'); return menu; }
    const status = /^1\*(\d{1,6})(?:\*(\d{4,8}))?#$/.exec(input);
    if (status) {
      const ref = `${temple.registryCode}/GRV/${status[1].padStart(6, '0')}`;
      const [c] = await store.find('grievances', { institution: temple.id, number: ref }, 1);
      const owner = c && c.devotee.contact?.kind === 'phone' && c.devotee.contact.value === caller ? c : null;
      if (!owner) { await note('status', 'denied', c?.id, 'caller_not_on_case'); return say('We could not find a complaint with that number for your mobile number.', 'ನಿಮ್ಮ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಗೆ ಆ ದೂರು ಸಂಖ್ಯೆ ಕಂಡುಬಂದಿಲ್ಲ.'); }
      if (!status[2]) {
        const issued = await publicGuarded(temple, action, owner.id, async tx => issueChallenge(tx, owner, 'ivr-status', at, 'public'));
        await sms(owner, issued.challenge.id, issued.phone!, codeText(owner, issued.code, (await S(owner.institution)).otpMinutes));
        await note('status-code', 'allowed', owner.id);
        return say('A one-time code has been sent to your mobile by SMS. Press 1, star, the complaint number, star, the code and hash.', 'ನಿಮ್ಮ ಮೊಬೈಲ್‌ಗೆ ಒಂದು ಬಾರಿಯ ಸಂಕೇತ ಕಳುಹಿಸಲಾಗಿದೆ. 1, ನಕ್ಷತ್ರ, ದೂರು ಸಂಖ್ಯೆ, ನಕ್ಷತ್ರ, ಸಂಕೇತ ಮತ್ತು ಹ್ಯಾಶ್ ಒತ್ತಿರಿ.');
      }
      try { await checkChallenge(owner, ['ivr-status'], status[2], at); } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        await note('status', 'denied', owner.id, error.reason);
        return say('That code is not correct or has expired.', 'ಆ ಸಂಕೇತ ಸರಿಯಿಲ್ಲ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ.', { error: error.reason });
      }
      await note('status', 'allowed', owner.id);
      const v = g.publicView(owner), label = statusLabels[v.status as keyof typeof statusLabels] ?? { en: v.status, kn: v.status };
      return say(`Complaint ${owner.number}: ${label.en}.${v.response ? ' The temple has answered; read the answer on the temple page with your access code.' : ''}`,
        `ದೂರು ${owner.number}: ${label.kn}.${v.response ? ' ದೇವಸ್ಥಾನ ಉತ್ತರಿಸಿದೆ; ಪ್ರವೇಶ ಸಂಕೇತದೊಂದಿಗೆ ದೇವಸ್ಥಾನದ ಪುಟದಲ್ಲಿ ಓದಿ.' : ''}`, { status: v.status });
    }
    if (input === '2#') {
      const place = { id: temple.id, jurisdiction: temple.jurisdiction } as Place;
      const callerKey = digest('callback|' + temple.id + '|' + caller).slice(0, 24);
      const r = await publicGuarded(temple, action, undefined, async tx => {
        const open = (await tx.find('supportRecords', { institution: temple.id, openKey: 'callback|' + callerKey }))[0];
        if (open) return { record: open, replayed: true };
        return create(tx, null, place, 'callback', { openKey: 'callback|' + callerKey, status: 'requested', restricted: true, data: { callerPhone: caller, caller: mask(caller), channel: 'ivr-simulated' } }, {},
          x => g.publicEvent(temple, action, 'allowed', at, correlation, x.id, { option: 'callback', channel: 'ivr-simulated' }));
      });
      return say('Thank you. The temple help desk will call you back during office hours.', 'ಧನ್ಯವಾದಗಳು. ದೇವಸ್ಥಾನದ ಸಹಾಯ ಕೇಂದ್ರ ಕಚೇರಿ ಸಮಯದಲ್ಲಿ ನಿಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡುತ್ತದೆ.', { callback: r.record.number, replayed: r.replayed });
    }
    await note('invalid', 'denied', undefined, 'invalid_choice');
    return { ...menu, error: 'invalid_choice' };
  }
  async function closeCallback(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'grievance.callback.close');
    const cb = await loadRecord(op, body.callback, 'callback', [P.route]);
    const place = placeOf(cb), outcome = typeof body.outcome === 'string' && callbackOutcomes.some(([k]) => k === body.outcome) ? body.outcome : null;
    const caseRef = body.case === undefined || body.case === '' ? undefined : typeof body.case === 'string' && uuidPattern.test(body.case) ? await store.get('grievances', body.case) : null;
    if (!outcome || caseRef === null || (caseRef && caseRef.institution !== cb.institution) || (outcome === 'complaint-recorded' && !caseRef)) return refuse(op, !outcome ? 'invalid_outcome' : 'case_required', 400, place, cb.id, facts(cb));
    return guarded(op, place, cb.id, async tx => {
      const fresh = (await tx.get('supportRecords', cb.id))!;
      const { callerPhone: _erased, ...kept } = fresh.data;
      const done = await transition(tx, fresh, 'requested', { status: 'closed', data: { ...kept, outcome, ...(caseRef ? { caseId: caseRef.id, caseNumber: caseRef.number } : {}), closedBy: op.actor.personId } }, op.actor.personId, 'closed: ' + outcome, ['openKey']);
      await tx.append(event(op, 'allowed', place, fresh.id, { ...facts(done), outcome, ...(caseRef ? caseFacts(caseRef) : {}) }));
      return { callback: done };
    });
  }
  // Calling back needs the number: shown to the help desk on request, evidenced (as the case contact is).
  async function callbackNumber(session: string, id: string) {
    const op = await operation(session, 'grievance.callback.number');
    const cb = await loadRecord(op, id, 'callback', [P.route]);
    if (!cb.data.callerPhone) return refuse(op, 'number_erased', 409, placeOf(cb), cb.id, facts(cb));
    await store.record(event(op, 'allowed', placeOf(cb), cb.id, facts(cb)));
    return { number: cb.data.callerPhone as string };
  }

  // ============ Reads ============
  async function overview(session: string) {
    const op = await operation(session, 'grievance.support.read');
    const a = op.actor.assignment;
    const temple = a ? await options.registry.temple(a.institution) : null;
    const place = temple ? { id: temple.id, jurisdiction: temple.jurisdiction } as Place : null;
    if (!temple || !place || !(isRoute(op, place) || isDecider(op, place) || isOverseer(op, place) || can(op, P.resolve, place, { caseId: a?.caseId }))) return refuse(op, core.reasonFor(op, [P.route, ...P.oversight]), 403, place ?? undefined, temple?.id);
    const route = isRoute(op, place), decider = isDecider(op, place), now = op.at, s = await settingsOf(temple.id);
    const all = await store.find('supportRecords', { institution: temple.id }, 20000);
    const of = (t: string) => all.filter(x => x.type === t).sort((x, y) => (y.seq ?? 0) - (x.seq ?? 0) || y.at.localeCompare(x.at));
    const missing = of('missing').map(r => ({ ...missingView(r, route), escalated: r.status === 'open' && now.getTime() - Date.parse(r.at) > minutes(s.settings.missingEscalateMinutes),
      minutesOpen: Math.round((now.getTime() - Date.parse(r.at)) / 60_000) }));
    const feedback = of('feedback');
    const ratings = feedback.map(f => f.data.rating as number);
    await store.record(event(op, 'allowed', place, temple.id, { found: of('found-item').length, missing: missing.length, escalated: missing.filter(m => m.escalated).length }));
    return { temple: { id: temple.id, name: temple.name, registryCode: temple.registryCode }, now: now.toISOString(), personId: op.actor.personId,
      settings: s.settings, sources: s.sources, productionReady: s.productionReady,
      found: of('found-item').map(r => itemView(r, route || (decider && r.status === 'release_pending'))), lost: route ? of('lost-report') : [], missing,
      callbacks: route ? of('callback').map(r => { const { callerPhone: _p, ...data } = r.data; return { ...r, data }; }) : [],
      exports: of('export'), blocks: route || isOverseer(op, place) ? of('block').map(r => { const { source: _s, ...data } = r.data; return { ...r, data }; }) : [],
      appeals: of('appeal').map(r => ({ id: r.id, number: r.number, caseId: r.caseId, status: r.status, at: r.at, channel: r.data.channel })),
      feedback: { count: ratings.length, average: ratings.length ? Math.round(ratings.reduce((t, x) => t + x, 0) / ratings.length * 10) / 10 : null, byRating: [1, 2, 3, 4, 5].map(n => ratings.filter(x => x === n).length),
        comments: route ? feedback.filter(f => f.data.comment).map(f => ({ caseNumber: f.data.caseNumber, rating: f.data.rating, comment: f.data.comment, at: f.at })) : [] },
      can: { desk: route, decide: route || decider, oversee: isOverseer(op, place) } };
  }
  const itemView = (r: SupportRecord, route: boolean) => route ? r : { ...r, data: { category: r.data.category, foundOn: r.data.foundOn, valuable: r.data.valuable, unclaimedAfter: r.data.unclaimedAfter } };
  // Restricted missing-person details (children, elderly, disabled): the help desk only; others see kind, status and times.
  const missingView = (r: SupportRecord, route: boolean) => route ? r : { id: r.id, number: r.number, type: r.type, status: r.status, at: r.at, by: r.by, restricted: r.restricted, data: { kind: r.data.kind } };
  async function record(session: string, id: string) {
    const op = await operation(session, 'grievance.support.record.read');
    const r = typeof id === 'string' && uuidPattern.test(id) ? await store.get('supportRecords', id) : null;
    const visible = r && !['attachment', 'challenge', 'intake', 'feedback'].includes(r.type) ? r : null;
    const place = visible ? placeOf(visible) : null;
    const route = !!place && isRoute(op, place), overseer = !!place && isOverseer(op, place), decider = !!place && isDecider(op, place);
    if (!visible || !(route || (decider && ['found-item', 'block'].includes(visible.type)) || (overseer && ['found-item', 'missing', 'export', 'block', 'appeal'].includes(visible.type)))) {
      return refuse(op, place ? core.reasonFor(op, [P.route, ...P.oversight], place) : core.reasonFor(op, [P.route]), 403, place ?? undefined, r?.id ?? (typeof id === 'string' ? id.slice(0, 64) : undefined));
    }
    await store.record(event(op, 'allowed', place!, visible.id, facts(visible)));
    const view = visible.type === 'missing' ? missingView(visible, route) : visible.type === 'found-item' ? itemView(visible, route || (decider && visible.status === 'release_pending')) : visible.type === 'callback' ? (() => { const { callerPhone: _p, ...data } = visible.data; return { ...visible, data }; })()
      : visible.type === 'block' ? (() => { const { source: _s, ...data } = visible.data; return { ...visible, data }; })() : visible;
    const me = op.actor.personId;
    // Audit trail of this record (allowed and refused), actions and outcomes only: evidence never holds names, numbers or descriptions.
    const events = options.evidenceLog ? (await options.evidenceLog.all()).filter(e => e.institution === visible.institution && e.record === visible.id)
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, actorType: e.actorType, role: e.role ?? null })) : null;
    return { record: view, personId: me, events, can: { desk: route, oversee: overseer,
      release: (route || decider) && visible.status === 'release_pending' && visible.data.claim?.by !== me, reunite: route && visible.status === 'found' && !(visible.restricted && visible.data.found?.by === me),
      decideExport: overseer && visible.type === 'export' && visible.status === 'requested' && visible.by !== me, decideBlock: (route || decider) && visible.type === 'block' && visible.status === 'proposed' && visible.by !== me } };
  }
  // Support facts of one case (attachments, appeals, feedback) for its readers; attachments listed only to those who may open them.
  async function forCase(session: string, id: string) {
    const op = await operation(session, 'grievance.support.case.read');
    const c = await loadCase(op, id, (x, place) => isRoute(op, place) || isAssignee(op, x) || isOverseer(op, place) || can(op, P.resolve, place, { ...ownCase(op.actor.assignment) }), [P.route, P.resolve, ...P.oversight]);
    const list = await store.find('supportRecords', { institution: c.institution, caseId: c.id }, 500);
    const opens = isRoute(op, placeOf(c)) || isAssignee(op, c);
    return { case: { id: c.id, number: c.number, status: c.status, appeals: c.appeals ?? 0, reopenedAt: c.reopenedAt ?? null, excludedOfficers: c.excludedOfficers ?? [] },
      attachments: opens ? list.filter(x => x.type === 'attachment').map(strip).map(x => ({ id: x.id, name: x.data.name, contentType: x.data.contentType, sizeBytes: x.data.sizeBytes, at: x.at, by: x.by })) : [],
      attachmentCount: list.filter(x => x.type === 'attachment').length,
      appeals: list.filter(x => x.type === 'appeal').map(x => ({ id: x.id, number: x.number, at: x.at, channel: x.data.channel, ...(opens ? { reason: x.data.reason, previousOutcome: x.data.previousResolution?.outcome } : {}) })),
      feedback: list.filter(x => x.type === 'feedback').map(x => ({ rating: x.data.rating, ...(isRoute(op, placeOf(c)) && x.data.comment ? { comment: x.data.comment } : {}), at: x.at })),
      can: { attach: (isRoute(op, placeOf(c)) || isAssignee(op, c)) && c.status !== 'resolved', appeal: isRoute(op, placeOf(c)) && c.status === 'resolved',
        recover: isRoute(op, placeOf(c)) && c.devotee.contact?.kind === 'phone', block: isRoute(op, placeOf(c)) && c.channel === 'public-web' } };
  }

  // ============ Background sweep: status SMS with opt-in, missing-person escalation, retention ============
  async function sweep() {
    const now = clock(), counts = { statusQueued: 0, escalated: 0, erased: 0, intakePurged: 0 };
    const cases = (await store.find('grievances', {}, 50000)).filter(c => c.devotee.smsUpdates && c.devotee.contact?.kind === 'phone');
    for (const c of cases) {
      if (!(await S(c.institution)).statusSms) continue;
      const status = publicStatus(c.status) + (c.reopenedAt ? ':' + (c.appeals ?? 0) : '');
      const tag = c.id + ':' + status;
      if ((await store.find('supportRecords', { institution: c.institution, dedupeKey: 'sms|' + tag }, 1)).length) continue;
      await store.transact(async tx => {
        if ((await tx.find('supportRecords', { institution: c.institution, dedupeKey: 'sms|' + tag })).length) return;
        const consentKey = await options.notices.recordConsent(tx, { institution: c.institution, jurisdiction: c.jurisdiction, phone: c.devotee.contact!.value, purposes: ['service-updates'], by: 'devotee', at: c.receivedAt, source: 'grievance-intake' });
        const label = statusLabels[publicStatus(c.status) as keyof typeof statusLabels] ?? { en: c.status, kn: c.status };
        const queued = await options.notices.queue(tx, { consentKey, purpose: 'service-updates', module: 'grievances', kind: 'grievance-status', tag, title: c.templeName,
          body: c.language === 'kn' ? `${c.templeName}: ನಿಮ್ಮ ದೂರು ${c.number} — ${label.kn}. ಉಲ್ಲೇಖ ಸಂಖ್ಯೆ ಮತ್ತು ಪ್ರವೇಶ ಸಂಕೇತದೊಂದಿಗೆ ದೇವಸ್ಥಾನದ ಪುಟದಲ್ಲಿ ನೋಡಿ.` : `${c.templeName}: your complaint ${c.number} is now "${label.en}". See it on the temple page with your reference and access code.`,
          subject: { id: c.id, number: c.number }, ...(c.synthetic ? { synthetic: true } : {}) });
        const r: SupportRecord = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, type: 'status-sms', caseId: c.id, dedupeKey: 'sms|' + tag, status: queued, data: { publicStatus: status }, by: 'system', at: now.toISOString(), version: 1, history: [] };
        if (await tx.insert('supportRecords', r) === 'duplicate') throw new Retry();
        await tx.append({ actor: 'grievance-support', actorType: 'service', action: 'grievance.status.sms', outcome: 'allowed', institution: c.institution, jurisdiction: c.jurisdiction, record: c.id, correlation: randomUUID(),
          policyVersion: G.version, at: now, detail: { ...caseFacts(c), publicStatus: publicStatus(c.status), queued } });
        if (queued === 'queued') counts.statusQueued++;
      }).catch(error => { if (!(error instanceof Retry)) throw error; });
    }
    for (const r of await store.find('supportRecords', { type: 'missing', status: 'open' }, 5000)) {
      const s = await S(r.institution);
      if (r.data.escalatedAt || now.getTime() - Date.parse(r.at) <= minutes(s.missingEscalateMinutes)) continue;
      await store.transact(async tx => {
        const fresh = await tx.get('supportRecords', r.id);
        if (!fresh || fresh.status !== 'open' || fresh.data.escalatedAt) return;
        if (!await tx.update('supportRecords', r.id, { version: fresh.version }, { data: { ...fresh.data, escalatedAt: now.toISOString() }, version: fresh.version + 1, history: [...fresh.history, entry('system', now.toISOString(), 'escalated to the control room')] })) throw new Retry();
        await tx.append({ actor: 'grievance-support', actorType: 'service', action: 'grievance.missing.escalate', outcome: 'allowed', institution: r.institution, jurisdiction: r.jurisdiction, record: r.id, correlation: randomUUID(),
          policyVersion: G.version, at: now, detail: { ...facts(r), restricted: !!r.restricted, afterMinutes: s.missingEscalateMinutes } });
        counts.escalated++;
      }).catch(error => { if (!(error instanceof Retry)) throw error; });
    }
    for (const r of await store.find('supportRecords', { type: 'missing' }, 5000)) {
      if (!['reunited', 'closed'].includes(r.status) || r.data.erasedAt) continue;
      const s = await S(r.institution);
      const closedAt = r.data.reunion?.at ?? r.data.closure?.at;
      if (!closedAt || now.getTime() - Date.parse(closedAt) < days(s.personDetailsDays)) continue;
      await store.transact(async tx => {
        const fresh = await tx.get('supportRecords', r.id);
        if (!fresh || fresh.data.erasedAt) return;
        const { name: _n, description: _d, reporterName: _r, reporterPhone: _p, reunion, ...kept } = fresh.data;
        const data = { ...kept, ...(reunion ? { reunion: { by: reunion.by, at: reunion.at, identityKind: reunion.identityKind } } : {}), erasedAt: now.toISOString() };
        if (!await tx.update('supportRecords', r.id, { version: fresh.version }, { data, version: fresh.version + 1, history: [...fresh.history, entry('system', now.toISOString(), 'personal details erased (GR-10)')] })) throw new Retry();
        await tx.append({ actor: 'grievance-support', actorType: 'service', action: 'grievance.missing.erase', outcome: 'allowed', institution: r.institution, jurisdiction: r.jurisdiction, record: r.id, correlation: randomUUID(),
          policyVersion: G.version, at: now, detail: { ...facts(r), retentionDays: s.personDetailsDays } });
        counts.erased++;
      }).catch(error => { if (!(error instanceof Retry)) throw error; });
    }
    // Source hashes of public submissions are kept only for the duplicate window (at most a week).
    for (const r of [...await store.find('supportRecords', { type: 'intake' }, 20000), ...await store.find('supportRecords', { type: 'source-window' }, 20000)]) {
      const last = r.type === 'source-window' ? ((r.data.recent ?? []) as { at: string }[]).reduce((m, x) => x.at > m ? x.at : m, r.at) : r.at;
      if (r.status === 'expired' || now.getTime() - Date.parse(last) < 169 * 3_600_000) continue;
      await store.transact(async tx => { const fresh = await tx.get('supportRecords', r.id); if (fresh && await tx.update('supportRecords', r.id, { version: fresh.version }, { status: 'expired', data: {}, version: fresh.version + 1 }, ['dedupeKey'])) counts.intakePurged++; }).catch(() => null);
    }
    return counts;
  }

  return {
    settingsOf, guardPublicIntake, overview, record, forCase, sweep,
    recordFoundItem, recordLostReport, matchLostReport, claimItem, releaseItem, disposeItem,
    reportMissing, missingFound, reunite, closeMissing,
    attachForDevotee, attachPublic, attachmentContent, appealForDevotee, appealPublic, feedbackPublic,
    requestExport, decideExport, exportFile, proposeBlock, decideBlock,
    requestCode, verifyCode, assistedRecovery, assistedRecoveryVerify, ivr, closeCallback, callbackNumber,
  };
}
export const statusLabels = {
  received: { en: 'Received', kn: 'ಸ್ವೀಕರಿಸಲಾಗಿದೆ' }, in_progress: { en: 'Being looked into', kn: 'ಪರಿಶೀಲನೆಯಲ್ಲಿದೆ' },
  responded: { en: 'Answered', kn: 'ಉತ್ತರಿಸಲಾಗಿದೆ' }, resolved: { en: 'Resolved', kn: 'ಪರಿಹರಿಸಲಾಗಿದೆ' },
};
export { categoryLabel };
export type GrievanceSupport = ReturnType<typeof makeGrievanceSupport>;
