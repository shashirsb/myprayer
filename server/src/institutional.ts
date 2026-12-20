import { itmsIdentity } from './temple-profile.ts';
// Institutional Extensions (Module 19): the shared context of the six opt-in capabilities (kalyana mantapa and programmes, publications and
// permitted media, religious education, goshala, scholarships, affiliated hospitals and charities), the public card workflow, the public page,
// Ministry oversight and the background sweep. The capabilities themselves are in src/institutional-mantapa.ts, -content.ts, -education.ts,
// -goshala.ts and -scholarships.ts.
//
// Principles (docs/modules/institutional-extensions.md):
//   - Opt-in per temple: each capability is a module on the same two-person Ministry gate (propose + decide). A temple whose capability is not
//     active accepts no writes for it, shows nothing publicly for it, and appears as "not active" to the Ministry.
//   - Reuse: temple settings and module gate (registry), scheduling (temple blackout days of Module 11, festival plans of Module 13), the evidence
//     chain and lineage, the Ministry pilot-rule path (family IN), the shared journal arithmetic, and the draft-then-independent-publish
//     pattern of festival notices.
//   - Staff-to-public publishing goes only through public cards (IN-12): the public page never reads a working record.
//   - Clinical records stay in the designated health system (IN-11): requests carrying clinical fields are refused and evidenced.
//   - Defaults are provisional and synthetic; production writes are refused until every IN rule has a departmental decision.
import { forLine } from './approval-line.ts';
import { holdsEo, ownMark } from './eo-own.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { DevoteeNotices } from './devotee-notices.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { Refusal, Retry, addDays, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityJournalEntry, HospitalityStore, HospitalityTx } from './hospitality-store.ts';
import type { InstBase, InstCard } from './institutional-store.ts';
import { capabilities, capabilityLabels, institutionalPending, institutionalPolicy, institutionalSettings, languageLabels } from './institutional-policy.ts';
import type { Capability, InstitutionalSettings } from './institutional-policy.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { istDay } from './settlement.ts';

export type InstitutionalOptions = HospitalityOptions & {
  evidenceLog?: { all(): Promise<EvidenceEvent[]> };
  // Simulated scholarship disbursement rail: returns a reference. Without one (and in production) no disbursement is made.
  payout?: (request: { institution: string; applicationNumber: string; amountMinor: number; payee: string; mode: string }) => Promise<{ reference: string }>;
  // Simulated link checker for affiliated institutions' public links (no network call is made by this system).
  linkCheck?: (url: string) => Promise<{ ok: boolean; note: string }>;
  // IN-15 (pre-GCP batch 10): devotee SMS consent and queueing (only where an outbound adapter exists; development: the local SMS simulator).
  notices?: DevoteeNotices;
};
export const P = institutionalPolicy.permissions;
export const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
export const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
export const phonePattern = /^[6-9]\d{9}$/;
export const systemActor = 'system:institutional';
export const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : null;
export const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const lines = (v: unknown, max = 12) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\r?\n|;|,/) : []).map(x => String(x).trim()).filter(Boolean).slice(0, max);
export const flag = (v: unknown) => v === true || v === 'true' || v === 'on' || v === 'yes';
export const ageOn = (dob: string, day: string) => { const y = Number(day.slice(0, 4)) - Number(dob.slice(0, 4)); return day.slice(5) < dob.slice(5) ? y - 1 : y; };
export const studentKeyOf = (name: string, dob: string) => createHash('sha256').update(name.toLowerCase().replace(/\s+/g, ' ') + '|' + dob).digest('hex').slice(0, 24);
export const addMonthsToDay = (day: string, months: number) => { const d = new Date(Date.parse(day + 'T12:00:00Z')); d.setUTCMonth(d.getUTCMonth() + months); return d.toISOString().slice(0, 10); };
// Requests carrying clinical fields are refused (IN-11): only the designated health system holds clinical records.
const clinicalKey = /patient|diagnos|treatment|prescri|admission|clinical|symptom|disease|medicine|medication|lab[-_ ]?result|test[-_ ]?result|ailment|surgery|vaccin|medical[-_ ]?(history|record|condition|notes?)/i;
export function clinicalFields(value: unknown, depth = 0): string[] {
  if (!value || typeof value !== 'object' || depth > 3) return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => [...(clinicalKey.test(k) ? [k.slice(0, 40)] : []), ...clinicalFields(v, depth + 1)]);
}
export const REFUSALS_403 = ['approver_not_independent', 'self_review_refused', 'authority_limit_exceeded', 'publisher_not_independent', 'verifier_not_independent', 'certifier_not_independent', 'confirmer_not_independent',
  'not_course_teacher'];

export function makeContext(store: HospitalityStore, access: FundAccess, options: InstitutionalOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, decide, placeOf, synthetic, readAs, reasonFor, activeIn, can, require } = core;
  const production = !!options.production;
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'> & { approvalLine?: string }) => {
    const approved = await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500);
    return forLine(institutionalSettings(approved.filter(v => v.rule.startsWith('IN-')), production), t);
  };
  type Effective = Awaited<ReturnType<typeof settingsOf>>;
  const policyRef = (e: Effective) => ({ version: e.policy.version, source: e.policy.source });
  const templeOf = async (institution: string) => (await options.registry.temple(institution))!;
  const numberFor = async (tx: HospitalityTx, institution: string, series: string) => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'INST-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const full = (op: Operation, place: Place) => P.full.some(p => can(op, p, place, readAs(op)));
  // Production gate (IN-1 … IN-14): every write is refused until the department has decided every rule for this district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const e = await settingsOf(temple);
    if (production && !e.productionReady) return refuse(op, 'institutional_rules_pending', 409, place, temple.id, { missing: e.missing.join(',') });
    return e;
  }
  // The acting person's own temple (operations always act there) with the production gate. `permissions` is checked as a read when `read` is set.
  async function mine(op: Operation, permissions: string[], read = false) {
    const { temple, place } = await core.ownTemple(op, permissions, read);
    const eff = read ? await settingsOf(temple) : await gate(op, temple, place);
    return { temple, place, eff, s: eff.settings };
  }
  // A record of one temple, loaded by id; any holder of one of `permissions` on THAT temple may act (a record of another temple is refused like a missing one).
  async function loadOwn<K extends 'instHalls' | 'instProgrammes' | 'instPublications' | 'instCourses' | 'instEnrolments' | 'instAnimals' | 'instSponsorships' | 'instSchemes' | 'instApplications' | 'instAffiliates' | 'instCards'>(
    op: Operation, kind: K, id: unknown, permissions: string[], read = false) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    const ref = typeof id === 'string' ? id.slice(0, 64) : undefined;
    const place = doc ? placeOf(doc as unknown as { institution: string; jurisdiction?: string }) : null;
    // Holding an approval permission is checked here as a read (the authority instrument, amount limit and independence are checked by `approver` once the record is known).
    await require(op, permissions, place, ref, readAs(op));
    const temple = await templeOf((doc as unknown as { institution: string }).institution);
    const eff = read ? await settingsOf(temple) : await gate(op, temple, place!);
    return { doc: doc!, place: place!, temple, eff, s: eff.settings };
  }
  // An independent approver (policy approval with a current authority instrument covering `amountMinor`; never the person who initiated it). When the rule allows
  // non-independent approval (`independent` false) the executive officer may decide too.
  async function approver(op: Operation, place: Place, a: { initiator: string; amountMinor: number; ref: string; independent?: boolean; reasonSelf?: string }) {
    const me = op.actor.personId;
    // The Executive Officer's own request (src/eo-own.ts): the EO may decide it, and it is marked; the approval still needs the EO's current authority (limit, instrument).
    const own = a.initiator === me && holdsEo(op.actor, place.id);
    const extra = { initiatorPersonId: own ? ownMark(op) : a.initiator, amountMinor: a.amountMinor };
    if (a.independent === false && can(op, P.configure, place)) return { authorityReference: undefined as string | undefined, own: false };
    if (!own && a.initiator === me && can(op, P.approve, place, { ...extra, initiatorPersonId: a.initiator + ':other' })) return refuse(op, a.reasonSelf ?? 'self_review_refused', 403, place, a.ref);
    if (!can(op, P.approve, place, extra) && can(op, P.approve, place, { ...extra, amountMinor: 0 })) return refuse(op, 'authority_limit_exceeded', 403, place, a.ref, { amountMinor: a.amountMinor });
    await require(op, [P.approve], place, a.ref, extra);
    return { ...decide(op, P.approve, place, extra)!, own };
  }
  // Clinical boundary (IN-11): any clinical field is refused and evidenced (the field names only, never the values).
  async function screen(op: Operation, place: Place, body: Record<string, unknown>, record?: string) {
    const bad = clinicalFields(body);
    if (bad.length) await refuse(op, 'clinical_data_not_accepted', 400, place, record, { fields: [...new Set(bad)].join(',').slice(0, 120) });
  }
  const lineage = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion: 'institutional-sweep', detail } as EvidenceInput);

  // One balanced journal entry per business event (demo account codes pending the departmental chart of accounts, IN-13).
  const accounts = {
    cash: { code: '1105-DEMO', name: 'Cash on hand (demo default)' }, bank: { code: '1110-DEMO', name: 'Bank, UPI and cheques in clearing (demo default)' },
    hallIncome: { code: '4510-DEMO', name: 'Kalyana mantapa hire income (demo default)' }, sponsorIncome: { code: '4520-DEMO', name: 'Goshala sponsorship income (demo default)' },
    scholarshipExpense: { code: '5610-DEMO', name: 'Scholarships disbursed (demo default)' },
  } as const;
  type AccountKey = keyof typeof accounts;
  async function post(tx: HospitalityTx, base: { institution: string; jurisdiction?: string; sourceKey: string; kind: string; by: string; at: Date; refs: Record<string, string>; memo: string; synthetic?: boolean }, lineList: [AccountKey, number][]) {
    const out = lineList.filter(([, v]) => v).map(([k, v]) => ({ account: accounts[k].code, name: accounts[k].name, debitMinor: Math.max(v, 0), creditMinor: Math.max(-v, 0) }));
    const debit = out.reduce((s, x) => s + x.debitMinor, 0), credit = out.reduce((s, x) => s + x.creditMinor, 0);
    if (debit !== credit || !debit) throw new Error('institutional_ledger_unbalanced');
    const e: HospitalityJournalEntry = { id: randomUUID(), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}), sourceKey: base.sourceKey, kind: base.kind, module: 'shared',
      businessDay: istDay(base.at), postedAt: base.at.toISOString(), postedBy: base.by, lines: out, totalMinor: debit, refs: base.refs, memo: base.memo, mapVersion: 'institutional-demo-default', ...(base.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('instJournal', e) === 'duplicate') throw new Retry();
    return e;
  }
  const cashAccount = (mode: string): AccountKey => mode === 'cash' ? 'cash' : 'bank';
  // Withdraw the current published card of a source inside the transaction of the change that made it stale (IN-12 republish on change); returns how many.
  async function withdrawCards(tx: HospitalityTx, sourceId: string, reason: string, at: string, by: string) {
    let n = 0;
    for (const card of await tx.find('instCards', { sourceId })) {
      if (card.status === 'published' && card.current) {
        if (!await tx.update('instCards', card.id, { status: 'published' }, { status: 'withdrawn', withdrawn: { by, at, reason, automatic: true } }, ['current'])) throw new Retry();
        n++;
      }
    }
    return n;
  }

  // Ministry read scope: the assignment's state and (when set) district, for holders of an oversight permission (or the module-change powers).
  async function ministryTemples(op: Operation) {
    const a = op.actor.assignment;
    const scope: RegistryScope | null = a && assignmentWorkspace(a.role) === 'ministry' && grantedPermissions(a).some(p => (P.ministry as readonly string[]).includes(p) || p === 'registry.propose' || p === 'registry.approve')
      ? { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) } : null;
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }
  return { store, core, options, production, settingsOf, policyRef, templeOf, numberFor, full, gate, mine, loadOwn, approver, screen, lineage, systemEvent, post, accounts, cashAccount, withdrawCards, ministryTemples };
}
export type Ctx = ReturnType<typeof makeContext>;

// ---------------------------------------------------------------------------------------------------------------------------------------------
// What may become a public card, and the fields of its source that make a published card stale when they change (IN-12).
type SourceKind = InstCard['sourceKind'];
const sourceTable = { programme: 'instProgrammes', publication: 'instPublications', course: 'instCourses', scheme: 'instSchemes', affiliate: 'instAffiliates' } as const;
const capabilityOf: Record<SourceKind, Capability> = { programme: 'mantapa', publication: 'publications', course: 'education', scheme: 'scholarships', affiliate: 'affiliates' };
export function stampOf(kind: SourceKind, doc: Record<string, any>): string {
  const pick: Record<SourceKind, unknown> = {
    programme: [doc.kind, doc.hallCode, doc.day, doc.start, doc.end, doc.title, doc.status],
    publication: [doc.kind, doc.title, doc.language, doc.status, doc.rights?.expiresOn ?? '', doc.media?.sha256 ?? ''],
    course: [doc.code, doc.title, doc.language, doc.startDay, doc.endDay, doc.status, doc.schedule],
    scheme: [doc.code, doc.name, doc.windowFrom, doc.windowTo, doc.maxAwardMinor, doc.status],
    affiliate: [doc.code, doc.name, doc.kind, doc.operatedBy, doc.linkUrl, doc.registrationRef ?? '', doc.status, doc.reviewDue ?? '', doc.services],
  };
  return createHash('sha256').update(JSON.stringify(pick[kind])).digest('hex').slice(0, 20);
}
// Why a source cannot be shown to the public today (null = eligible). Marriages are never public; clinical content is never accepted.
export function ineligible(kind: SourceKind, doc: Record<string, any>, today: string, s: InstitutionalSettings): string | null {
  if (kind === 'programme') return doc.kind === 'marriage' ? 'marriage_never_public' : !s.culturalPublicListing ? 'public_listing_not_allowed' : doc.status !== 'confirmed' && doc.status !== 'requested' ? 'programme_not_open' : doc.day < today ? 'programme_in_the_past' : null;
  if (kind === 'publication') return doc.status !== 'cleared' ? 'publication_not_cleared' : doc.media && s.mediaRightsRequired && (!doc.rights || doc.rights.expiresOn < today) ? 'media_permission_lapsed' : null;
  if (kind === 'course') return doc.status !== 'open' ? 'course_not_open' : doc.endDay < today ? 'course_ended' : null;
  if (kind === 'scheme') return doc.status !== 'approved' ? 'scheme_not_approved' : doc.windowTo < today ? 'scheme_window_closed' : null;
  return doc.status !== 'active' ? 'affiliate_not_reviewed' : !doc.reviewDue || doc.reviewDue < today ? 'affiliate_review_overdue' : null;
}

export function makeInstitutional(ctx: Ctx) {
  const { store, core, options, settingsOf, numberFor, mine, loadOwn, approver, screen, lineage, systemEvent, ministryTemples } = ctx;
  const { event, refuse, guarded, activeIn, can, placeOf, synthetic, operation, require, readAs } = core;
  const cardFacts = (c: InstCard) => ({ card: c.id, cardNumber: c.number, sourceKind: c.sourceKind, source: c.sourceId, sourceNumber: c.sourceNumber, revision: c.revision });
  const sourceOf = async (kind: SourceKind, id: unknown) => (typeof id === 'string' && uuidPattern.test(id) ? await store.get(sourceTable[kind], id) : null) as (InstBase & Record<string, any>) | null;
  const modules = async (institution: string) => Object.fromEntries(await Promise.all(capabilities.map(async c => [c, (await core.moduleOf(institution, c)).state]))) as Record<Capability, string>;

  const textsOf = (body: Record<string, unknown>, languages: string[]) => {
    const texts: InstCard['texts'] = {};
    for (const [lang] of languageLabels) {
      const raw = (body.texts as Record<string, Record<string, unknown>> | undefined)?.[lang];
      const title = text(body['title_' + lang] ?? raw?.title, 3, 120), summary = text(body['summary_' + lang] ?? raw?.summary, 10, 600);
      if (title && summary && (lang === 'kn' || lang === 'en')) texts[lang] = { title, summary };
    }
    return { texts, missing: languages.filter(l => !(texts as Record<string, unknown>)[l]) };
  };

  return {
    // ---- Temple home: the six capabilities, their state and what the signed-in person may do. ----
    async overview(session: string) {
      const op = await operation(session, 'institutional.overview.read');
      const { temple, place, eff } = await mine(op, [...P.read], true);
      const today = istDay(op.at), states = await modules(temple.id);
      const [halls, programmes, publications, courses, animals, schemes, affiliates, cards, changes] = await Promise.all([store.find('instHalls', { institution: temple.id }, 500), store.find('instProgrammes', { institution: temple.id }, 20000),
        store.find('instPublications', { institution: temple.id }, 5000), store.find('instCourses', { institution: temple.id }, 2000), store.find('instAnimals', { institution: temple.id }, 20000),
        store.find('instSchemes', { institution: temple.id }, 500), store.find('instAffiliates', { institution: temple.id }, 500), store.find('instCards', { institution: temple.id }, 20000),
        store.find('changes', { templeId: temple.id, status: 'pending' }, 50)]);
      await store.record(event(op, 'allowed', place, temple.id, { capabilitiesActive: capabilities.filter(c => states[c] === 'active').length }));
      const counts: Record<Capability, Record<string, number>> = {
        mantapa: { halls: halls.filter(h => h.status === 'active').length, upcoming: programmes.filter(p => p.status !== 'cancelled' && p.day >= today).length },
        publications: { items: publications.length, cleared: publications.filter(p => p.status === 'cleared').length },
        education: { open: courses.filter(c => c.status === 'open').length, courses: courses.length }, goshala: { animals: animals.filter(a => a.status === 'active').length },
        scholarships: { approved: schemes.filter(x => x.status === 'approved').length, schemes: schemes.length }, affiliates: { active: affiliates.filter(a => a.status === 'active').length, listed: affiliates.length } };
      return { temple, place, today, personId: op.actor.personId, capabilities: capabilityLabels.map(([id, label]) => ({ id, label, state: states[id], pending: changes.find(c => c.module === id) ?? null, counts: counts[id] })),
        cards: { draft: cards.filter(c => c.status === 'draft').length, published: cards.filter(c => c.status === 'published').length }, sources: eff.sources, productionReady: eff.productionReady, settings: eff.settings,
        can: { configure: can(op, P.configure, place), approve: can(op, P.approve, place, readAs(op)), operate: can(op, P.operate, place), account: can(op, P.account, place), teach: can(op, P.teach, place) }, pending: institutionalPending };
    },

    // ---- Public cards (IN-12): author, independent publish, withdraw. The only content the public page shows. ----
    async cards(session: string) {
      const op = await operation(session, 'institutional.card.read');
      const { temple, place, s } = await mine(op, [...P.read], true);
      const cards = (await store.find('instCards', { institution: temple.id }, 20000)).sort((a, b) => b.seq - a.seq);
      await store.record(event(op, 'allowed', place, temple.id, { cards: cards.length }));
      return { temple, place, today: istDay(op.at), personId: op.actor.personId, languages: s.publicLanguages, cards,
        can: { author: can(op, P.configure, place), publish: can(op, P.approve, place, readAs(op)) || (!s.publishIndependent && can(op, P.configure, place)) } };
    },
    async draftCard(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.card.draft');
      const src = typeof body.source === 'object' && body.source ? body.source as Record<string, unknown> : { kind: body.sourceKind, id: body.sourceId };
      const kind = typeof src.kind === 'string' && Object.hasOwn(sourceTable, src.kind) ? src.kind as SourceKind : null;
      const doc = kind ? await sourceOf(kind, src.id) : null;
      const place = doc ? placeOf(doc) : null;
      await require(op, [P.configure], place, typeof src.id === 'string' ? src.id.slice(0, 64) : undefined);
      const temple = await ctx.templeOf(doc!.institution), eff = await ctx.gate(op, temple, place!), s = eff.settings;
      await screen(op, place!, body, doc!.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const { texts, missing } = textsOf(body, s.publicLanguages);
      const reasonNo = kind === 'programme' && doc!.kind === 'marriage' ? 'marriage_never_public' : ineligible(kind!, doc!, istDay(op.at), s);
      const link = kind === 'affiliate' ? doc!.linkUrl as string : undefined;
      const invalid = !s.publicPages ? 'public_pages_disabled' : !requestKey ? 'request_key_required' : missing.length ? 'language_missing' : reasonNo;
      if (invalid) return refuse(op, invalid, invalid === 'language_missing' || invalid === 'request_key_required' ? 400 : 409, place!, doc!.id, { sourceKind: kind!, ...(missing.length ? { missing: missing.join(',') } : {}) });
      const print = fingerprint({ kind, id: doc!.id, texts });
      return guarded(op, place!, doc!.id, async tx => {
        await activeIn(tx, doc!.institution, capabilityOf[kind!]);
        const [existing] = await tx.find('instCards', { institution: doc!.institution, requestKey });
        if (existing) {
          if (existing.authoredBy !== op.actor.personId || fingerprint({ kind: existing.sourceKind, id: existing.sourceId, texts: existing.texts }) !== print) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place!, existing.id, { ...cardFacts(existing), replayed: true }));
          return { card: existing, replayed: true };
        }
        const fresh = await tx.get(sourceTable[kind!], doc!.id) as (InstBase & Record<string, any>) | null;
        if (!fresh) throw new Refusal('source_not_found', 404);
        const prior = await tx.find('instCards', { sourceId: doc!.id });
        if (prior.some(c => c.draftOpen)) throw new Refusal('card_draft_already_open', 409, { sourceKind: kind! });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, doc!.institution, 'CRD');
        const card: InstCard = { id: randomUUID(), institution: doc!.institution, jurisdiction: doc!.jurisdiction, number, seq, requestKey: requestKey!, capability: capabilityOf[kind!], sourceKind: kind!, sourceId: doc!.id,
          sourceNumber: doc!.number ?? doc!.code, revision: prior.reduce((m, c) => Math.max(m, c.revision), 0) + 1, texts, ...(link ? { link } : {}), ...(kind === 'programme' ? { day: doc!.day as string } : {}),
          status: 'draft', draftOpen: true, authoredBy: op.actor.personId, authoredAt: at, sourceVersion: fresh.version, sourceStamp: stampOf(kind!, fresh), ...synthetic(op) };
        if (await tx.insert('instCards', card) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place!, card.id, { ...cardFacts(card), languages: Object.keys(texts).join(',') }));
        return { card, replayed: false };
      });
    },
    async publishCard(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.card.publish');
      const { doc: c0, place, eff } = await loadOwn(op, 'instCards', body.card, [P.approve, P.configure]);
      const s = eff.settings;
      const independent = s.publishIndependent;
      if (independent && c0.authoredBy === op.actor.personId && !holdsEo(op.actor, place.id)) return refuse(op, 'publisher_not_independent', 403, place, c0.id, cardFacts(c0));
      if (independent) await approver(op, place, { initiator: c0.authoredBy, amountMinor: 0, ref: c0.id, reasonSelf: 'publisher_not_independent' });
      const src = await sourceOf(c0.sourceKind, c0.sourceId);
      return guarded(op, place, c0.id, async tx => {
        await activeIn(tx, c0.institution, capabilityOf[c0.sourceKind]);
        const c = await tx.get('instCards', c0.id);
        if (!c || c.status !== 'draft') throw new Refusal('card_not_draft', 409, { status: c?.status ?? 'missing' });
        const fresh = await tx.get(sourceTable[c.sourceKind], c.sourceId) as (InstBase & Record<string, any>) | null;
        if (!fresh || !src) throw new Refusal('source_not_found', 404);
        if (stampOf(c.sourceKind, fresh) !== c.sourceStamp) throw new Refusal('source_changed_since_draft', 409, cardFacts(c));
        const why = ineligible(c.sourceKind, fresh, istDay(op.at), s);
        if (why) throw new Refusal(why, 409, cardFacts(c));
        if (!s.publicPages) throw new Refusal('public_pages_disabled', 409);
        const at = op.at.toISOString();
        const [prior] = (await tx.find('instCards', { sourceId: c.sourceId })).filter(v => v.current);
        if (prior && !await tx.update('instCards', prior.id, { status: 'published' }, { status: 'superseded' }, ['current'])) throw new Retry();
        if (!await tx.update('instCards', c.id, { status: 'draft' }, { status: 'published', current: true, publishedBy: op.actor.personId, publishedAt: at }, ['draftOpen'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, c.id, { ...cardFacts(c), authoredBy: c.authoredBy, ...(prior ? { supersedes: prior.number } : {}) }));
        return { card: { ...c, status: 'published' as const, current: true as const, publishedBy: op.actor.personId, publishedAt: at }, superseded: prior?.number ?? null };
      });
    },
    async withdrawCard(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.card.withdraw');
      const { doc: c0, place } = await loadOwn(op, 'instCards', body.card, [P.configure, P.approve]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, c0.id, cardFacts(c0));
      return guarded(op, place, c0.id, async tx => {
        const c = await tx.get('instCards', c0.id);
        if (!c || (c.status !== 'published' && c.status !== 'draft')) throw new Refusal('card_not_active', 409, { status: c?.status ?? 'missing' });
        const at = op.at.toISOString();
        if (!await tx.update('instCards', c.id, { status: c.status }, { status: 'withdrawn', withdrawn: { by: op.actor.personId, at, reason, automatic: false } }, ['current', 'draftOpen'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, c.id, { ...cardFacts(c), reason: redactText(reason) }));
        return { card: { ...c, status: 'withdrawn' as const, withdrawn: { by: op.actor.personId, at, reason, automatic: false } } };
      });
    },

    // ---- Public page: published cards of active capabilities only; each card is re-checked against its source at read time. No staff, no personal data. ----
    async publicView(templeCode: string) {
      const temple = options.registry.byCode ? await options.registry.byCode(templeCode) : null;
      if (!temple) return null;
      const eff = await settingsOf(temple), s = eff.settings, today = istDay(core.clock());
      const states = await modules(temple.id);
      const closed = { temple: { name: temple.name, code: temple.registryCode }, open: false as const, sections: {} as Record<string, never[]> };
      if (!s.publicPages || (ctx.production && !eff.productionReady) || !capabilities.some(c => states[c] === 'active')) return closed;
      const published = (await store.find('instCards', { institution: temple.id, status: 'published' }, 5000)).filter(c => c.current && states[c.capability as Capability] === 'active');
      const sections: Record<string, unknown[]> = {};
      for (const c of published.sort((a, b) => a.number.localeCompare(b.number))) {
        const src = await sourceOf(c.sourceKind, c.sourceId);
        if (!src || ineligible(c.sourceKind, src, today, s) || stampOf(c.sourceKind, src) !== c.sourceStamp) continue;
        const extra = c.sourceKind === 'affiliate' ? { kind: src.kind, operatedBy: src.operatedBy, services: src.services } : c.sourceKind === 'publication' ? { kind: src.kind, language: src.language, mediaType: src.media?.mime ?? null, ...(src.media?.stored && s.mediaStorage && s.publicMediaDownload ? { mediaUrl: '/v1/public/institutions/media/' + c.id, mediaBytes: src.media.sizeBytes } : {}) }
          : c.sourceKind === 'programme' ? { kind: src.kind, day: src.day, start: src.start, end: src.end, hall: src.hallName } : c.sourceKind === 'course' ? { language: src.language, level: src.level, startDay: src.startDay, endDay: src.endDay }
          : { windowFrom: src.windowFrom, windowTo: src.windowTo, classes: src.classes };
        (sections[c.sourceKind + 's'] ??= []).push({ number: c.number, revision: c.revision, texts: c.texts, ...(c.link ? { link: c.link } : {}), ...extra, publishedAt: c.publishedAt ?? null });
      }
      return { temple: { name: temple.name, code: temple.registryCode }, open: true as const, languages: s.publicLanguages, sections };
    },

    // ---- Ministry oversight (IN-14): per-temple capability state and aggregates only; never names, contacts or text. ----
    async ministryView(session: string) {
      const op = await operation(session, 'institutional.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, ...(await figures(t, op.at)) })));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      const a = op.actor.assignment!;
      return { scope, today: istDay(op.at), rows, capabilities: capabilityLabels.map(([id, label]) => ({ id, label })), pending: institutionalPending, personId: op.actor.personId,
        canPropose: grantedPermissions(a).includes('registry.propose'), canDecide: grantedPermissions(a).includes('registry.approve') };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'institutional.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: fingerprint({ templeId }).slice(0, 16) });
      const eff = await settingsOf(t);
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, {}));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, today: istDay(op.at), sources: eff.sources, ...(await figures(t, op.at)) };
    },

    // ---- Background sweep: automatic withdrawal of stale cards (source changed, event over, permission lapsed, review overdue) and erasure of personal data after retention. ----
    async sweep(limit = 500) {
      const at = core.clock(), today = istDay(at);
      let withdrawn = 0, erased = 0, flagged = 0;
      for (const card of (await store.find('instCards', { status: 'published' }, limit)).filter(c => c.current)) {
        const src = await sourceOf(card.sourceKind, card.sourceId);
        const temple = await options.registry.temple(card.institution);
        if (!temple) continue;
        const s = (await settingsOf(temple)).settings;
        const why = !src ? 'source_missing' : ineligible(card.sourceKind, src, today, s) ?? (s.republishOnChange && stampOf(card.sourceKind, src) !== card.sourceStamp ? 'source_changed' : null);
        if (!why) continue;
        const done = await store.transact(async tx => {
          if (!await tx.update('instCards', card.id, { status: 'published' }, { status: 'withdrawn', withdrawn: { by: systemActor, at: at.toISOString(), reason: why, automatic: true } }, ['current'])) return false;
          await tx.append(systemEvent('institutional.card.withdraw', card.institution, card.jurisdiction, card.id, at, { ...cardFacts(card), reason: why, automatic: true }));
          return true;
        });
        if (done) withdrawn++;
      }
      // Affiliated institutions whose re-check is overdue are flagged for review (IN-10); the card was withdrawn above.
      for (const a of (await store.find('instAffiliates', { status: 'active' }, limit)).filter(x => x.reviewDue && x.reviewDue < today)) {
        const done = await store.transact(async tx => {
          if (!await tx.update('instAffiliates', a.id, { version: a.version }, { status: 'draft', version: a.version + 1, history: [...a.history, entry(systemActor, at.toISOString(), 'review_overdue', { reviewDue: a.reviewDue! })] })) return false;
          await tx.append(systemEvent('institutional.affiliate.review_overdue', a.institution, a.jurisdiction, a.id, at, { affiliate: a.id, affiliateNumber: a.number, reviewDue: a.reviewDue! }));
          return true;
        });
        if (done) flagged++;
      }
      erased = await eraseDue(ctx, at, limit);
      return { withdrawn, flagged, erased };
    },
  };

  async function figures(t: TempleRecord, at: Date) {
    const eff = await settingsOf(t), s = eff.settings, today = istDay(at);
    const lo = addDays(today, -s.ministryWindowDays), hi = addDays(today, s.ministryWindowDays);
    const states = await modules(t.id);
    const changes = await store.find('changes', { templeId: t.id, status: 'pending' }, 50);
    const [halls, programmes, publications, courses, enrolments, sessions, animals, feed, sponsorships, schemes, applications, affiliates, cards] = await Promise.all([store.find('instHalls', { institution: t.id }, 500),
      store.find('instProgrammes', { institution: t.id }, 20000), store.find('instPublications', { institution: t.id }, 5000), store.find('instCourses', { institution: t.id }, 2000), store.find('instEnrolments', { institution: t.id }, 50000),
      store.find('instSessions', { institution: t.id }, 50000), store.find('instAnimals', { institution: t.id }, 20000), store.find('instFeed', { institution: t.id }, 50000), store.find('instSponsorships', { institution: t.id }, 20000),
      store.find('instSchemes', { institution: t.id }, 500), store.find('instApplications', { institution: t.id }, 50000), store.find('instAffiliates', { institution: t.id }, 500), store.find('instCards', { institution: t.id }, 20000)]);
    const inWindow = programmes.filter(p => p.day >= lo && p.day <= hi);
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    return { modules: states, pending: Object.fromEntries(changes.map(c => [c.module, c])), rulesMissing: eff.missing, window: s.ministryWindowDays,
      mantapa: { halls: halls.filter(h => h.status === 'active').length, programmes: inWindow.length, requested: inWindow.filter(p => p.status === 'requested').length, confirmed: inWindow.filter(p => p.status === 'confirmed').length,
        completed: inWindow.filter(p => p.status === 'completed').length, cancelled: inWindow.filter(p => p.status === 'cancelled').length, collectedMinor: sum(inWindow.map(p => p.receivedMinor)), refundDueMinor: sum(inWindow.map(p => p.refundDueMinor - p.refundedMinor)) },
      publications: { items: publications.length, cleared: publications.filter(p => p.status === 'cleared').length, mediaPermissionsLapsed: publications.filter(p => p.media && p.rights && p.rights.expiresOn < today).length },
      education: { courses: courses.length, open: courses.filter(c => c.status === 'open').length, enrolled: enrolments.filter(e => e.status === 'enrolled').length, sessionsHeld: sessions.length,
        certificatesIssued: enrolments.filter(e => e.certificate?.status === 'issued').length },
      goshala: { animals: animals.filter(a => a.status === 'active').length, deceased: animals.filter(a => a.status === 'deceased').length, transferred: animals.filter(a => a.status === 'transferred').length,
        pendingConfirmations: animals.reduce((n, a) => n + a.events.filter(e => e.status === 'recorded' && (e.type === 'death' || e.type === 'transfer-out')).length, 0),
        feedLogsInWindow: feed.filter(f => f.day >= lo && f.day <= hi).length, sponsorshipsMinor: sum(sponsorships.filter(x => x.from >= lo && x.from <= hi).map(x => x.amountMinor)) },
      scholarships: { schemes: schemes.filter(x => x.status === 'approved').length, budgetMinor: sum(schemes.filter(x => x.status === 'approved').map(x => x.budgetMinor)), committedMinor: sum(schemes.map(x => x.committedMinor)),
        disbursedMinor: sum(schemes.map(x => x.disbursedMinor)), received: applications.filter(a => a.status === 'received').length, verified: applications.filter(a => a.status === 'verified').length,
        awarded: applications.filter(a => a.status === 'awarded').length },
      affiliates: { active: affiliates.filter(a => a.status === 'active').length, overdueReview: affiliates.filter(a => a.reviewDue && a.reviewDue < today).length, linkFailures: affiliates.filter(a => a.linkCheck?.result === 'failed').length },
      cards: { published: cards.filter(c => c.status === 'published').length, draft: cards.filter(c => c.status === 'draft').length, withdrawn: cards.filter(c => c.status === 'withdrawn').length } };
  }
}
export type Institutional = ReturnType<typeof makeInstitutional>;

// Personal data erased after its retention period (IN-13, IN-4, IN-8): names and contacts are replaced; counts, amounts and numbers stay for the books.
async function eraseDue(ctx: Ctx, at: Date, limit: number) {
  const { store, settingsOf, options, systemEvent } = ctx;
  const today = istDay(at);
  let erased = 0;
  const temples = new Map<string, Awaited<ReturnType<typeof settingsOf>>['settings']>();
  const settings = async (institution: string) => { if (!temples.has(institution)) { const t = await options.registry.temple(institution); if (t) temples.set(institution, (await settingsOf(t)).settings); } return temples.get(institution); };
  const gone = (days: number, from: string) => addDays(from, days) <= today;
  for (const p of (await store.find('instProgrammes', {}, limit)).filter(x => !x.erasedAt && (x.status === 'completed' || x.status === 'cancelled'))) {
    const s = await settings(p.institution);
    if (!s || !gone(s.contactRetentionDays, p.day)) continue;
    if (await store.transact(async tx => { const ok = await tx.update('instProgrammes', p.id, { version: p.version }, { organiser: { name: '(erased)', phone: '' }, erasedAt: at.toISOString(), version: p.version + 1 });
      if (ok) await tx.append(systemEvent('institutional.programme.erase', p.institution, p.jurisdiction, p.id, at, { programme: p.id, programmeNumber: p.number })); return ok; })) erased++;
  }
  for (const x of (await store.find('instSponsorships', {}, limit)).filter(y => !y.erasedAt)) {
    const s = await settings(x.institution);
    if (!s || !gone(s.contactRetentionDays, x.to)) continue;
    if (await store.transact(async tx => { const ok = await tx.update('instSponsorships', x.id, { version: x.version }, { sponsor: { name: '(erased)', phone: '' }, erasedAt: at.toISOString(), version: x.version + 1 });
      if (ok) await tx.append(systemEvent('institutional.sponsorship.erase', x.institution, x.jurisdiction, x.id, at, { sponsorship: x.id, sponsorshipNumber: x.number })); return ok; })) erased++;
  }
  const courses = new Map((await store.find('instCourses', {}, 5000)).map(c => [c.id, c]));
  for (const e of (await store.find('instEnrolments', {}, limit)).filter(y => !y.erasedAt)) {
    const c = courses.get(e.courseId), s = await settings(e.institution);
    if (!c || !s || (c.status !== 'closed' && c.status !== 'cancelled') || !gone(s.studentRetentionDays, c.endDay)) continue;
    if (await store.transact(async tx => { const ok = await tx.update('instEnrolments', e.id, { version: e.version }, { student: { name: '(erased)', dob: e.student.dob.slice(0, 4) + '-01-01' }, erasedAt: at.toISOString(), version: e.version + 1 });
      if (ok) await tx.append(systemEvent('institutional.enrolment.erase', e.institution, e.jurisdiction, e.id, at, { studentRecord: e.id, studentRecordNumber: e.number })); return ok; })) erased++;
  }
  for (const a of (await store.find('instApplications', {}, limit)).filter(y => !y.erasedAt && (y.status === 'rejected' || y.status === 'declined' || (y.status === 'awarded' && y.disbursedMinor >= (y.award?.amountMinor ?? 0))))) {
    const s = await settings(a.institution);
    if (!s || !gone(s.applicantRetentionDays, (a.award?.at ?? a.verification?.at ?? a.recordedAt).slice(0, 10))) continue;
    if (await store.transact(async tx => { const ok = await tx.update('instApplications', a.id, { version: a.version }, { applicant: { name: '(erased)', dob: a.applicant.dob.slice(0, 4) + '-01-01' }, docs: [], erasedAt: at.toISOString(), version: a.version + 1 });
      if (ok) await tx.append(systemEvent('institutional.application.erase', a.institution, a.jurisdiction, a.id, at, { application: a.id, applicationNumber: a.number })); return ok; })) erased++;
  }
  return erased;
}
