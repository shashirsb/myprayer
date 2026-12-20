// Publications and permitted media (Module 19, IN-3) and affiliated hospitals and charities (IN-10, IN-11).
//
// Publications: the temple catalogues books, periodicals, audio, video and photographs. A media file is only described (name, type, size,
// SHA-256): no file is stored by this module. Media is published only with a recorded permission (rights holder, basis, dates, evidence reference)
// that an independent person clears; a permission that lapses withdraws the item from the public page.
//     publication: draft ─► (rights recorded) ─► cleared (independent) ─► public card (IN-12) ─► withdrawn
// Affiliated institutions: a record of a hospital, dispensary, school or charity the temple operates or is affiliated with, with a public https
// link and a non-clinical summary. Clinical records stay in the designated health system: any clinical field in a request is refused (IN-11).
// A different person reviews each record (and again within the set number of months); the link is checked through a simulated checker.
//     affiliate: draft ─► active (independent review, link ok) ─► card ─► overdue review ─► draft again
import { holdsEo } from './eo-own.ts';
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, Retry, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { InstAffiliate, InstPublication } from './institutional-store.ts';
import { affiliateKindLabels, languageLabels, mimeLabels, operatedByLabels, publicationKindLabels } from './institutional-policy.ts';
import { P, addMonthsToDay, clinicalFields, codePattern, entry, fingerprint, intOf, lines, phonePattern } from './institutional.ts';
import type { Ctx } from './institutional.ts';
import { istDay } from './settlement.ts';

const rightsBases: [string, string][] = [['temple-authored', 'Authored or recorded by the temple'], ['owner-permission', 'Written permission of the owner'], ['licence', 'Licence'], ['public-domain', 'Public domain']];
export const rightsBasisLabels = rightsBases;
const hostBlocked = /^(localhost|.*\.local|.*\.internal|\d{1,3}(\.\d{1,3}){3}|\[.*\])$/i;
export function validLink(value: unknown, httpsOnly: boolean): string | null {
  if (typeof value !== 'string' || value.length > 300) return null;
  try {
    const u = new URL(value.trim());
    if ((u.protocol !== 'https:' && (httpsOnly || u.protocol !== 'http:')) || u.username || u.password || hostBlocked.test(u.hostname) || !u.hostname.includes('.')) return null;
    return u.toString();
  } catch { return null; }
}

export function makeContent(ctx: Ctx) {
  const { store, core, options, numberFor, mine, loadOwn, approver, screen, lineage, policyRef, withdrawCards } = ctx;
  const { operation, event, refuse, guarded, activeIn, can, placeOf, synthetic, readAs } = core;
  const pubFacts = (p: Pick<InstPublication, 'id' | 'number' | 'kind'>) => ({ publication: p.id, publicationNumber: p.number, kind: p.kind });
  const affFacts = (a: Pick<InstAffiliate, 'id' | 'number' | 'code' | 'kind'>) => ({ affiliate: a.id, affiliateNumber: a.number, affiliateCode: a.code, kind: a.kind });
  const modeOk = (x: string, list: [string, string][]) => list.some(([k]) => k === x);

  return {
    // ---- Publications ----
    async publications(session: string) {
      const op = await operation(session, 'institutional.publication.read');
      const { temple, place, s } = await mine(op, [...P.read], true);
      const [items, cards] = await Promise.all([store.find('instPublications', { institution: temple.id }, 5000), store.find('instCards', { institution: temple.id, sourceKind: 'publication' }, 5000)]);
      await store.record(event(op, 'allowed', place, temple.id, { publications: items.length }));
      const today = istDay(op.at);
      return { temple, place, today, personId: op.actor.personId, moduleState: (await core.moduleOf(temple.id, 'publications')).state, settings: s,
        kinds: publicationKindLabels.filter(([k]) => s.publicationKinds.includes(k)), languages: languageLabels.filter(([k]) => s.publicationLanguages.includes(k)),
        publications: items.sort((a, b) => b.seq - a.seq).map(p => ({ ...p, rightsLapsed: !!p.media && !!p.rights && p.rights.expiresOn < today, card: cards.filter(c => c.sourceId === p.id).sort((x, y) => y.revision - x.revision)[0]?.status ?? null })),
        can: { create: can(op, P.configure, place), clear: can(op, P.approve, place, readAs(op)), withdraw: can(op, P.configure, place) } };
    },
    async publication(session: string, id: string) {
      const op = await operation(session, 'institutional.publication.read');
      const { doc: p, place, s } = await loadOwn(op, 'instPublications', id, [...P.read], true);
      const cards = (await store.find('instCards', { sourceId: p.id }, 50)).sort((a, b) => b.revision - a.revision);
      await store.record(event(op, 'allowed', place, p.id, pubFacts(p)));
      return { publication: p, today: istDay(op.at), personId: op.actor.personId, settings: s, cards, bases: rightsBases, events: await lineage(p.institution, new Set([p.id, ...cards.map(c => c.id)])),
        can: { rights: p.status !== 'withdrawn' && can(op, P.configure, place), clear: p.status === 'draft' && p.createdBy !== op.actor.personId && p.rights?.recordedBy !== op.actor.personId && can(op, P.approve, place, { initiatorPersonId: p.createdBy, amountMinor: 0 }),
          clearHeld: p.status === 'draft' && can(op, P.approve, place, readAs(op)), withdraw: p.status !== 'withdrawn' && can(op, P.configure, place), draftCard: p.status === 'cleared' && can(op, P.configure, place) } };
    },
    async createPublication(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.publication.create');
      const { temple, place, s } = await mine(op, [P.configure]);
      await screen(op, place, body);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const kind = typeof body.kind === 'string' && s.publicationKinds.includes(body.kind) ? body.kind : null, language = typeof body.language === 'string' && s.publicationLanguages.includes(body.language) ? body.language : null;
      const title = text(body.title, 3, 160), author = text(body.author, 2, 120), summary = text(body.summary, 10, 600);
      const isbn = body.isbn === undefined || body.isbn === '' ? undefined : typeof body.isbn === 'string' && /^[0-9Xx-]{10,17}$/.test(body.isbn.trim()) ? body.isbn.trim() : null;
      const m = body.media && typeof body.media === 'object' ? body.media as Record<string, unknown> : body.mediaName ? { name: body.mediaName, mime: body.mediaMime, sizeBytes: body.mediaSizeBytes, sha256: body.mediaSha256 } : null;
      let media: InstPublication['media'];
      let mediaError: string | null = null;
      if (m && (m.name || m.mime || m.sha256)) {
        const name = text(m.name, 3, 120), mime = typeof m.mime === 'string' && s.mediaMimeTypes.includes(m.mime) ? m.mime : null, size = intOf(m.sizeBytes), sha = typeof m.sha256 === 'string' && /^[0-9a-f]{64}$/.test(m.sha256) ? m.sha256 : null;
        mediaError = !name ? 'media_name_required' : !mime ? 'media_type_not_allowed' : size === null || size < 1 || size > s.maxMediaMb * 1_048_576 ? 'media_too_large' : !sha ? 'media_checksum_required' : null;
        if (!mediaError) media = { name: name!, mime: mime!, sizeBytes: size!, sha256: sha! };
      }
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_publication_kind' : !language ? 'invalid_language' : !title ? 'title_required' : !author ? 'author_required' : !summary ? 'summary_required' : isbn === null ? 'invalid_isbn' : mediaError;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ kind, language, title, author, summary, isbn: isbn ?? null, media: media ?? null });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'publications', ['not_requested', 'suspended']);
        const [existing] = await tx.find('instPublications', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.createdBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { ...pubFacts(existing), replayed: true }));
          return { publication: existing, replayed: true };
        }
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, temple.id, 'PUB');
        const p: InstPublication = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, kind: kind!, title: title!, language: language!, author: author!, summary: summary!,
          ...(isbn ? { isbn } : {}), ...(media ? { media } : {}), status: 'draft', createdBy: op.actor.personId, createdAt: at, version: 1, history: [entry(op.actor.personId, at, 'created', { kind: kind! })], policy: policyRef(await ctx.settingsOf(temple)), ...synthetic(op) };
        if (await tx.insert('instPublications', p) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, p.id, { ...pubFacts(p), language: language!, title: redactText(title!, 160), ...(media ? { mime: media.mime, sizeBytes: media.sizeBytes, sha256: media.sha256 } : {}) }));
        return { publication: p, replayed: false };
      });
    },
    // The permission to publish a media file (IN-3): holder, basis, dates and the reference to the evidence kept by the temple.
    async recordRights(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.publication.rights');
      const { doc: p0, place, s } = await loadOwn(op, 'instPublications', body.publication, [P.configure]);
      await screen(op, place, body, p0.id);
      const today = istDay(op.at), holder = text(body.holder, 3, 120), basis = typeof body.basis === 'string' && modeOk(body.basis, rightsBases) ? body.basis : null;
      const grantedOn = validDay(body.grantedOn) ? body.grantedOn : null, expiresOn = validDay(body.expiresOn) ? body.expiresOn : null;
      const evidenceRef = typeof body.evidenceRef === 'string' && refPattern.test(body.evidenceRef.trim()) ? body.evidenceRef.trim() : null;
      const invalid = p0.status === 'withdrawn' ? 'publication_withdrawn' : !holder ? 'rights_holder_required' : !basis ? 'invalid_rights_basis' : !grantedOn || grantedOn > today ? 'invalid_granted_date' : !expiresOn || expiresOn <= today ? 'invalid_expiry_date'
        : addMonthsToDay(grantedOn, s.rightsMaxYears * 12) < expiresOn ? 'permission_too_long' : !evidenceRef ? 'evidence_reference_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, p0.id, { ...pubFacts(p0), field: invalid });
      return guarded(op, place, p0.id, async tx => {
        await activeIn(tx, p0.institution, 'publications', ['not_requested', 'suspended']);
        const p = await tx.get('instPublications', p0.id);
        if (!p || p.status === 'withdrawn') throw new Refusal('publication_withdrawn', 409);
        const at = op.at.toISOString(), rights = { holder: holder!, basis: basis!, grantedOn: grantedOn!, expiresOn: expiresOn!, evidenceRef: evidenceRef!, recordedBy: op.actor.personId, recordedAt: at };
        // A new permission on a cleared item needs clearing again (it may now cover different terms).
        if (!await tx.update('instPublications', p.id, { version: p.version }, { rights, status: 'draft', version: p.version + 1, history: [...p.history, entry(op.actor.personId, at, 'rights_recorded', { expiresOn: expiresOn!, basis: basis! })] })) throw new Retry();
        const stale = await withdrawCards(tx, p.id, 'rights_changed', at, op.actor.personId);
        await tx.append(event(op, 'allowed', place, p.id, { ...pubFacts(p), holder: redactText(holder!), basis: basis!, grantedOn: grantedOn!, expiresOn: expiresOn!, evidenceRef: redactText(evidenceRef!), cardsWithdrawn: stale }));
        return { publication: { ...p, rights, status: 'draft' as const } };
      });
    },
    async clearPublication(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.publication.clear');
      const { doc: p0, place, s } = await loadOwn(op, 'instPublications', body.publication, [P.approve]);
      const me = op.actor.personId;
      if ((p0.createdBy === me || p0.rights?.recordedBy === me) && !holdsEo(op.actor, place.id)) return refuse(op, 'approver_not_independent', 403, place, p0.id, pubFacts(p0));
      const auth = await approver(op, place, { initiator: p0.createdBy, amountMinor: 0, ref: p0.id });
      const decision = body.decision === 'clear' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      const today = istDay(op.at);
      const invalid = !decision ? 'invalid_decision' : !reason ? 'reason_required' : p0.status !== 'draft' ? 'publication_not_draft' : decision === 'clear' && p0.media && s.mediaRightsRequired && !p0.rights ? 'media_permission_required'
        : decision === 'clear' && p0.rights && p0.rights.expiresOn < today ? 'media_permission_lapsed' : null;
      if (invalid) return refuse(op, invalid, invalid === 'invalid_decision' || invalid === 'reason_required' ? 400 : 409, place, p0.id, { ...pubFacts(p0), field: invalid });
      return guarded(op, place, p0.id, async tx => {
        await activeIn(tx, p0.institution, 'publications', ['not_requested', 'suspended']);
        const p = await tx.get('instPublications', p0.id);
        if (!p || p.status !== 'draft') throw new Refusal('publication_not_draft', 409);
        const at = op.at.toISOString(), status = decision === 'clear' ? 'cleared' as const : 'withdrawn' as const;
        if (!await tx.update('instPublications', p.id, { version: p.version }, { status, version: p.version + 1, history: [...p.history, entry(me, at, decision === 'clear' ? 'cleared' : 'rejected', auth.own ? { auto: true } : undefined)] })) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, p.id, { ...pubFacts(p), decision: decision!, createdBy: p.createdBy, rightsRecordedBy: p.rights?.recordedBy ?? '', decisionReason: redactText(reason!) }), action: 'institutional.publication.' + decision });
        return { publication: { ...p, status } };
      });
    },
    async withdrawPublication(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.publication.withdraw');
      const { doc: p0, place } = await loadOwn(op, 'instPublications', body.publication, [P.configure]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, p0.id, pubFacts(p0));
      return guarded(op, place, p0.id, async tx => {
        await activeIn(tx, p0.institution, 'publications', ['not_requested', 'suspended']);
        const p = await tx.get('instPublications', p0.id);
        if (!p || p.status === 'withdrawn') throw new Refusal('publication_withdrawn', 409);
        const at = op.at.toISOString();
        if (!await tx.update('instPublications', p.id, { version: p.version }, { status: 'withdrawn', version: p.version + 1, history: [...p.history, entry(op.actor.personId, at, 'withdrawn')] })) throw new Retry();
        const stale = await withdrawCards(tx, p.id, 'publication_withdrawn', at, op.actor.personId);
        await tx.append(event(op, 'allowed', place, p.id, { ...pubFacts(p), reason: redactText(reason), cardsWithdrawn: stale }));
        return { publication: { ...p, status: 'withdrawn' as const } };
      });
    },

    // ---- Affiliated hospitals and charities ----
    async affiliates(session: string) {
      const op = await operation(session, 'institutional.affiliate.read');
      const { temple, place, s } = await mine(op, [...P.read], true);
      const [items, cards] = await Promise.all([store.find('instAffiliates', { institution: temple.id }, 500), store.find('instCards', { institution: temple.id, sourceKind: 'affiliate' }, 2000)]);
      await store.record(event(op, 'allowed', place, temple.id, { affiliates: items.length }));
      const today = istDay(op.at);
      return { temple, place, today, personId: op.actor.personId, moduleState: (await core.moduleOf(temple.id, 'affiliates')).state, settings: s,
        kinds: affiliateKindLabels.filter(([k]) => s.affiliateKinds.includes(k)), operators: operatedByLabels,
        affiliates: items.sort((a, b) => a.seq - b.seq).map(a => ({ ...a, overdue: !!a.reviewDue && a.reviewDue < today, card: cards.filter(c => c.sourceId === a.id).sort((x, y) => y.revision - x.revision)[0]?.status ?? null })),
        can: { create: can(op, P.configure, place), review: can(op, P.approve, place, readAs(op)), check: can(op, P.configure, place) || can(op, P.operate, place) } };
    },
    async affiliate(session: string, id: string) {
      const op = await operation(session, 'institutional.affiliate.read');
      const { doc: a, place, s } = await loadOwn(op, 'instAffiliates', id, [...P.read], true);
      const cards = (await store.find('instCards', { sourceId: a.id }, 50)).sort((x, y) => y.revision - x.revision);
      await store.record(event(op, 'allowed', place, a.id, affFacts(a)));
      return { affiliate: a, today: istDay(op.at), personId: op.actor.personId, settings: s, cards, events: await lineage(a.institution, new Set([a.id, ...cards.map(c => c.id)])),
        can: { update: a.status !== 'withdrawn' && can(op, P.configure, place), check: a.status !== 'withdrawn' && (can(op, P.configure, place) || can(op, P.operate, place)),
          review: a.status !== 'withdrawn' && a.createdBy !== op.actor.personId && can(op, P.approve, place, { initiatorPersonId: a.createdBy, amountMinor: 0 }), reviewHeld: can(op, P.approve, place, readAs(op)),
          withdraw: a.status !== 'withdrawn' && can(op, P.configure, place), draftCard: a.status === 'active' && can(op, P.configure, place) } };
    },
    async saveAffiliate(session: string, body: Record<string, unknown>) {
      const creating = typeof body.affiliate !== 'string';
      const op = await operation(session, creating ? 'institutional.affiliate.create' : 'institutional.affiliate.update');
      const existing = creating ? null : await loadOwn(op, 'instAffiliates', body.affiliate, [P.configure]);
      const base = existing ? { temple: existing.temple, place: existing.place, s: existing.s } : await mine(op, [P.configure]);
      const { temple, place, s } = base;
      await screen(op, place, body, existing?.doc.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = creating ? (typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null) : existing!.doc.code;
      const name = text(body.name, 3, 120), kind = typeof body.kind === 'string' && s.affiliateKinds.includes(body.kind) ? body.kind : null;
      const operatedBy = typeof body.operatedBy === 'string' && modeOk(body.operatedBy, operatedByLabels) ? body.operatedBy : s.operatedByRequired ? null : 'partner';
      const registrationRef = typeof body.registrationRef === 'string' && body.registrationRef.trim() && refPattern.test(body.registrationRef.trim()) ? body.registrationRef.trim() : undefined;
      const linkUrl = validLink(body.linkUrl, s.linkHttpsOnly);
      const services = lines(body.services, 8).map(x => text(x, 3, 60)).filter((x): x is string => !!x);
      const kn = text(body.summary_kn ?? (body.summary as Record<string, unknown> | undefined)?.kn, 10, 600) ?? undefined, en = text(body.summary_en ?? (body.summary as Record<string, unknown> | undefined)?.en, 10, 600) ?? undefined;
      const phone = body.contactPhone === undefined || body.contactPhone === '' ? undefined : typeof body.contactPhone === 'string' && /^(\+?[0-9][0-9 -]{6,14}[0-9])$/.test(body.contactPhone.trim()) ? body.contactPhone.trim() : null;
      void phonePattern;
      const missingSummary = s.publicLanguages.filter(l => !(l === 'kn' ? kn : en));
      const invalid = !requestKey && creating ? 'request_key_required' : !code ? 'invalid_code' : !name ? 'name_required' : !kind ? 'invalid_affiliate_kind' : !operatedBy ? 'operated_by_required' : s.requireRegistrationRef && !registrationRef ? 'registration_reference_required'
        : !linkUrl ? 'invalid_public_link' : !services.length ? 'services_required' : missingSummary.length ? 'summary_language_missing' : phone === null ? 'invalid_phone' : null;
      if (invalid) return refuse(op, invalid, 400, place, existing?.doc.id, { field: invalid, ...(missingSummary.length ? { missing: missingSummary.join(',') } : {}) });
      // Services are a short list of non-clinical categories (e.g. "outpatient care", "scholarship counselling"); clinical wording is refused too (IN-11).
      const clinicalService = services.find(x => clinicalFields({ [x]: 1 }).length);
      if (clinicalService) return refuse(op, 'clinical_data_not_accepted', 400, place, existing?.doc.id, { fields: 'services' });
      const print = fingerprint({ code, name, kind, operatedBy, registrationRef: registrationRef ?? null, linkUrl, services, kn: kn ?? null, en: en ?? null, phone: phone ?? null });
      return guarded(op, place, existing?.doc.id ?? requestKey!, async tx => {
        await activeIn(tx, temple.id, 'affiliates', ['not_requested', 'suspended']);
        const at = op.at.toISOString();
        if (creating) {
          const [replay] = await tx.find('instAffiliates', { institution: temple.id, requestKey });
          if (replay) {
            if (replay.fingerprint !== print || replay.createdBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
            await tx.append(event(op, 'allowed', place, replay.id, { ...affFacts(replay), replayed: true }));
            return { affiliate: replay, replayed: true };
          }
          const [taken] = await tx.find('instAffiliates', { institution: temple.id, code });
          if (taken) throw new Refusal('affiliate_code_taken', 409, { affiliateCode: code! });
          const { seq, number } = await numberFor(tx, temple.id, 'AFF');
          const a: InstAffiliate = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, code: code!, name: name!, kind: kind!, operatedBy: operatedBy!,
            ...(registrationRef ? { registrationRef } : {}), linkUrl: linkUrl!, services, summary: { ...(kn ? { kn } : {}), ...(en ? { en } : {}) }, ...(phone ? { contactPhone: phone } : {}), status: 'draft', createdBy: op.actor.personId, createdAt: at, version: 1,
            history: [entry(op.actor.personId, at, 'created', { kind: kind! })], policy: policyRef(await ctx.settingsOf(temple)), ...synthetic(op) };
          if (await tx.insert('instAffiliates', a) === 'duplicate') throw new Retry();
          await tx.append(event(op, 'allowed', place, a.id, { ...affFacts(a), name: redactText(name!), operatedBy: operatedBy!, link: a.linkUrl }));
          return { affiliate: a, replayed: false };
        }
        const a = await tx.get('instAffiliates', existing!.doc.id);
        if (!a || a.status === 'withdrawn') throw new Refusal('affiliate_withdrawn', 409);
        // Any change to what the public sees puts the record back to draft: it is reviewed again and its card withdrawn (IN-10, IN-12).
        const set: Partial<InstAffiliate> = { name: name!, kind: kind!, operatedBy: operatedBy!, ...(registrationRef ? { registrationRef } : {}), linkUrl: linkUrl!, services, summary: { ...(kn ? { kn } : {}), ...(en ? { en } : {}) },
          ...(phone ? { contactPhone: phone } : {}), fingerprint: print, status: 'draft', version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, 'updated')] };
        if (!await tx.update('instAffiliates', a.id, { version: a.version }, set, ['reviewDue', 'lastReviewedOn', 'reviewedBy', 'linkCheck'])) throw new Retry();
        const stale = await withdrawCards(tx, a.id, 'affiliate_changed', at, op.actor.personId);
        await tx.append({ ...event(op, 'allowed', place, a.id, { ...affFacts(a), changedLink: a.linkUrl !== linkUrl, cardsWithdrawn: stale }), action: 'institutional.affiliate.update' });
        { const { reviewDue: _d, lastReviewedOn: _l, reviewedBy: _r, linkCheck: _c, ...rest } = { ...a, ...set }; return { affiliate: rest as InstAffiliate, replayed: false }; }
      });
    },
    // Simulated link check (no network call is made): a link on a host ending in .invalid or containing "down" fails.
    async checkLink(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.affiliate.link_check');
      const { doc: a0, place } = await loadOwn(op, 'instAffiliates', body.affiliate, [P.configure, P.operate]);
      const checked = options.linkCheck ? await options.linkCheck(a0.linkUrl) : (() => { const host = new URL(a0.linkUrl).hostname; const fail = host.endsWith('.invalid') || host.includes('down'); return { ok: !fail, note: fail ? 'Simulated checker: host not reachable' : 'Simulated checker: reachable' }; })();
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'affiliates', ['not_requested', 'suspended']);
        const a = await tx.get('instAffiliates', a0.id);
        if (!a || a.status === 'withdrawn') throw new Refusal('affiliate_withdrawn', 409);
        const at = op.at.toISOString(), linkCheck = { at, by: op.actor.personId, result: checked.ok ? 'ok' as const : 'failed' as const, note: checked.note };
        if (!await tx.update('instAffiliates', a.id, { version: a.version }, { linkCheck, version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, 'link_checked', { result: linkCheck.result })] })) throw new Retry();
        // A failed check withdraws the public card until the link is fixed and the record reviewed again.
        const stale = checked.ok ? 0 : await withdrawCards(tx, a.id, 'link_check_failed', at, op.actor.personId);
        await tx.append(event(op, 'allowed', place, a.id, { ...affFacts(a), result: linkCheck.result, cardsWithdrawn: stale }));
        return { affiliate: { ...a, linkCheck }, simulated: true };
      });
    },
    // Independent review (IN-10): a different person confirms the record and its link; the next review falls due after the set number of months.
    async reviewAffiliate(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.affiliate.review');
      const { doc: a0, place, s } = await loadOwn(op, 'instAffiliates', body.affiliate, [P.approve]);
      const auth = await approver(op, place, { initiator: a0.createdBy, amountMinor: 0, ref: a0.id });
      const decision = body.decision === 'approve' || body.decision === 'withdraw' ? body.decision : null, reason = text(body.reason, 5, 250);
      const invalid = !decision ? 'invalid_decision' : !reason ? 'reason_required' : a0.status === 'withdrawn' ? 'affiliate_withdrawn' : decision === 'approve' && a0.linkCheck?.result !== 'ok' ? 'link_check_required' : null;
      if (invalid) return refuse(op, invalid, invalid === 'invalid_decision' || invalid === 'reason_required' ? 400 : 409, place, a0.id, { ...affFacts(a0), field: invalid });
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'affiliates', ['not_requested', 'suspended']);
        const a = await tx.get('instAffiliates', a0.id);
        if (!a || a.status === 'withdrawn') throw new Refusal('affiliate_withdrawn', 409);
        const at = op.at.toISOString(), today = istDay(op.at);
        const set: Partial<InstAffiliate> = decision === 'approve'
          ? { status: 'active', lastReviewedOn: today, reviewDue: addMonthsToDay(today, s.reviewEveryMonths), reviewedBy: op.actor.personId, version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, 'reviewed', auth.own ? { auto: true } : undefined)] }
          : { status: 'withdrawn', version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, 'withdrawn')] };
        if (!await tx.update('instAffiliates', a.id, { version: a.version }, set)) throw new Retry();
        const stale = decision === 'withdraw' ? await withdrawCards(tx, a.id, 'affiliate_withdrawn', at, op.actor.personId) : 0;
        await tx.append({ ...event(op, 'allowed', place, a.id, { ...affFacts(a), decision: decision!, createdBy: a.createdBy, ...(decision === 'approve' ? { reviewDue: set.reviewDue! } : {}), decisionReason: redactText(reason!), cardsWithdrawn: stale }),
          action: 'institutional.affiliate.' + (decision === 'approve' ? 'review' : 'withdraw') });
        return { affiliate: { ...a, ...set } };
      });
    },
    async withdrawAffiliate(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'institutional.affiliate.withdraw');
      const { doc: a0, place } = await loadOwn(op, 'instAffiliates', body.affiliate, [P.configure]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, a0.id, affFacts(a0));
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'affiliates', ['not_requested', 'suspended']);
        const a = await tx.get('instAffiliates', a0.id);
        if (!a || a.status === 'withdrawn') throw new Refusal('affiliate_withdrawn', 409);
        const at = op.at.toISOString();
        if (!await tx.update('instAffiliates', a.id, { version: a.version }, { status: 'withdrawn', version: a.version + 1, history: [...a.history, entry(op.actor.personId, at, 'withdrawn')] })) throw new Retry();
        const stale = await withdrawCards(tx, a.id, 'affiliate_withdrawn', at, op.actor.personId);
        await tx.append(event(op, 'allowed', place, a.id, { ...affFacts(a), reason: redactText(reason), cardsWithdrawn: stale }));
        return { affiliate: { ...a, status: 'withdrawn' as const } };
      });
    },
  };
}
export type Content = ReturnType<typeof makeContent>;
export { mimeLabels, uuidPattern };
