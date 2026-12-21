import { itmsIdentity } from './temple-profile.ts';
// Temple identity (M02-02; pre-GCP batch 7; rule RG-2, provisional): the public names of the temple, its campuses and shrines and the presiding
// deities, in every required language, published by version.
//
//   draft (executive officer, temple.publish, own temple only) ──► submit ──► published by a Ministry registry approver with jurisdiction who is not
//   the drafter (RG-2) ──► the previous published version is superseded, never edited ──► rollback publishes an earlier version again as a new
//   version, with a reason and (RG-2) the same approval. The public page /temple-identity/<temple> shows the published version only.
import { createHash, randomUUID } from 'node:crypto';
import type { FundAccess, Operation } from './fund-core.ts';
import { Refusal, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, TempleProfile } from './hospitality-store.ts';
import type { TempleRecord } from './registry.ts';
import { languageLabels, registryFamily } from './registry-policy.ts';
import type { RegistrySettings } from './registry-policy.ts';

type Names = Record<string, string>;
// The script each language must be written in (a name copied in English into the Kannada field is refused as untranslated).
const scripts: Record<string, RegExp> = { en: /[A-Za-z]/, kn: /[ಀ-೿]/, ta: /[஀-௿]/, te: /[ఀ-౿]/, hi: /[ऀ-ॿ]/ };
const canonical = (v: unknown): string => Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ':' + canonical((v as Record<string, unknown>)[k])).join(',') + '}' : JSON.stringify(v ?? null);
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const codePattern = /^[A-Z0-9][A-Z0-9-]{1,15}$/;

// Validates the identity content against the required languages. Returns the clean content or the first problem.
export function identityContent(raw: unknown, languages: string[]): { content: TempleProfile['content'] } | { error: string; field?: string } {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  if (!r) return { error: 'invalid_content' };
  function names(v: unknown, field: string, min = 2, max = 120, optional = false): Names | { error: string; field: string } {
    const o = v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
    const out: Names = {};
    for (const lang of languages) {
      const s = typeof o[lang] === 'string' ? (o[lang] as string).trim() : '';
      if (!s) { if (optional) continue; return { error: 'translation_missing', field: field + '.' + lang }; }
      if (s.length < min || s.length > max || /[<>]/.test(s)) return { error: 'invalid_text', field: field + '.' + lang };
      if (!scripts[lang]?.test(s)) return { error: 'translation_missing', field: field + '.' + lang };
      out[lang] = s;
    }
    return out;
  }
  const bad = (x: unknown): x is { error: string; field: string } => !!x && typeof x === 'object' && 'error' in x;
  const top = names(r.names, 'names'), deity = names(r.deity, 'deity'), description = names(r.description, 'description', 10, 1000, true);
  for (const x of [top, deity, description]) if (bad(x)) return x;
  const campuses: TempleProfile['content']['campuses'] = [], shrines: TempleProfile['content']['shrines'] = [];
  const rawCampuses = Array.isArray(r.campuses) ? r.campuses : [], rawShrines = Array.isArray(r.shrines) ? r.shrines : [];
  if (rawCampuses.length > 20 || rawShrines.length > 50) return { error: 'too_many_entries' };
  for (const [i, c] of rawCampuses.entries()) {
    const o = c as Record<string, unknown>, code = typeof o?.code === 'string' ? o.code.trim().toUpperCase() : '';
    if (!codePattern.test(code) || campuses.some(x => x.code === code)) return { error: 'invalid_code', field: `campuses.${i}.code` };
    const n = names(o.names, `campuses.${i}.names`); if (bad(n)) return n;
    campuses.push({ code, names: n as Names });
  }
  for (const [i, c] of rawShrines.entries()) {
    const o = c as Record<string, unknown>, code = typeof o?.code === 'string' ? o.code.trim().toUpperCase() : '', campus = typeof o?.campus === 'string' ? o.campus.trim().toUpperCase() : '';
    if (!codePattern.test(code) || shrines.some(x => x.code === code)) return { error: 'invalid_code', field: `shrines.${i}.code` };
    if (!campuses.some(x => x.code === campus)) return { error: 'unknown_campus', field: `shrines.${i}.campus` };
    const n = names(o.names, `shrines.${i}.names`); if (bad(n)) return n;
    const d = names(o.deity, `shrines.${i}.deity`); if (bad(d)) return d;
    shrines.push({ code, campus, names: n as Names, deity: d as Names });
  }
  return { content: { names: top as Names, deity: deity as Names, description: description as Names, campuses, shrines } };
}

export function makeTempleIdentity(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, can, readAs, synthetic } = core;
  const production = !!options.production;
  const own = (t: TempleRecord) => ({ id: t.id, jurisdiction: t.jurisdiction });
  const ministry = (t: TempleRecord) => ({ id: t.stateScope, jurisdiction: t.jurisdiction });
  const keyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
  const entry = (by: string, at: string, action: string) => ({ at, by, action });
  async function settings(op: Operation, t: TempleRecord) {
    const rg = await registryFamily.forDistrict(store, t.stateScope, t.jurisdiction, production);
    if (production && !rg.productionReady) return refuse(op, 'registry_rules_pending', 409, own(t), t.id, { missing: rg.missing.join(',') });
    return rg.settings as RegistrySettings;
  }
  // The executive officer's own temple (temple.publish).
  async function ownTemple(op: Operation) {
    const a = op.actor.assignment, t = a ? await options.registry.temple(a.institution) : null;
    if (!t || !can(op, 'temple.publish', own(t))) return refuse(op, 'permission_denied', 403, t ? own(t) : undefined);
    return t;
  }
  const facts = (p: TempleProfile) => ({ profile: p.id, version: p.version, sha256: p.sha256, languages: p.languages.join(','), campuses: p.content.campuses.length, shrines: p.content.shrines.length });
  const view = (p: TempleProfile) => { const { openKey: _o, ...rest } = p; return rest; };
  async function load(op: Operation, id: unknown) {
    const p = typeof id === 'string' && uuidPattern.test(id) ? await store.get('templeProfiles', id) : null;
    const t = p ? await options.registry.temple(p.institution) : null;
    if (!p || !t) return refuse(op, 'profile_not_found', 404);
    return { p, t };
  }
  async function publish(tx: Parameters<Parameters<typeof guarded>[3]>[0], x: TempleProfile, set: Partial<TempleProfile>, by: string, at: string) {
    const prev = (await tx.find('templeProfiles', { institution: x.institution, status: 'published' }))[0];
    if (prev) { if (!await tx.update('templeProfiles', prev.id, { status: 'published' }, { status: 'superseded', supersededBy: x.version, history: [...prev.history, entry(by, at, 'superseded')] } as never)) throw new Refusal('concurrent_change', 409); }
    if (!await tx.update('templeProfiles', x.id, { status: x.status }, { ...set, status: 'published', publishedAt: at, history: [...x.history, entry(by, at, 'published')] } as never, ['openKey'])) throw new Refusal('concurrent_change', 409);
    return { ...x, ...set, status: 'published' as const, publishedAt: at, openKey: undefined, previous: prev?.version ?? null };
  }

  return {
    // Draft a new version (or revise the open draft named by `profile`).
    async draft(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.identity.draft');
      const t = await ownTemple(op), s = await settings(op, t), requestKey = keyOf(body);
      const checked = identityContent(body.content, s.languages);
      if (!requestKey && !body.profile) return refuse(op, 'request_key_required', 400, own(t), t.id);
      if ('error' in checked) return refuse(op, checked.error, 400, own(t), t.id, { field: checked.field ?? '' });
      const content = checked.content, digest = sha(canonical(content));
      // The published name is the registered name (no second spelling in dashboards, documents or public pages): a mismatch is refused, naming the field.
      const registered = registeredNameMismatch(t, content);
      if (registered) return refuse(op, 'identity_name_differs_from_registry', 400, own(t), t.id, { field: registered });
      return guarded(op, own(t), t.id, async tx => {
        const at = tx.now().toISOString();
        if (body.profile) {
          const x = typeof body.profile === 'string' && uuidPattern.test(body.profile) ? await tx.get('templeProfiles', body.profile) : null;
          if (!x || x.institution !== t.id) throw new Refusal('profile_not_found', 404);
          if (x.status !== 'draft') throw new Refusal('profile_not_draft', 409, { status: x.status });
          if (!await tx.update('templeProfiles', x.id, { status: 'draft', sha256: x.sha256 }, { content, sha256: digest, languages: s.languages, history: [...x.history, entry(op.actor.personId, at, 'revised')] } as never)) throw new Refusal('concurrent_change', 409);
          const next = { ...x, content, sha256: digest, languages: s.languages };
          await tx.append(event(op, 'allowed', own(t), x.id, { ...facts(next), revised: true }));
          return { profile: view(next), replayed: false };
        }
        const [seen] = await tx.find('templeProfiles', { institution: t.id, requestKey: requestKey! });
        if (seen) { if (seen.draftedBy !== op.actor.personId || seen.sha256 !== digest) throw new Refusal('request_key_reused', 409); return { profile: view(seen), replayed: true }; }
        const version = await tx.nextNumber(t.id, 'RG-ID');
        const p: TempleProfile = { id: randomUUID(), institution: t.id, jurisdiction: t.jurisdiction, stateScope: t.stateScope, version, requestKey: requestKey!, openKey: t.id, status: 'draft', languages: s.languages,
          content, sha256: digest, draftedBy: op.actor.personId, draftedAt: at, history: [entry(op.actor.personId, at, 'drafted')], ...synthetic(op) };
        if (await tx.insert('templeProfiles', p) === 'duplicate') throw new Refusal('identity_draft_open', 409);
        await tx.append(event(op, 'allowed', own(t), p.id, facts(p)));
        return { profile: view(p), replayed: false };
      });
    },
    async submit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.identity.submit');
      const t = await ownTemple(op);
      const { p } = await load(op, body.profile);
      if (p.institution !== t.id) return refuse(op, 'profile_not_found', 404, own(t), t.id);
      return guarded(op, own(t), p.id, async tx => {
        const x = (await tx.get('templeProfiles', p.id))!;
        if (x.status === 'submitted') return { profile: view(x), replayed: true };
        if (x.status !== 'draft') throw new Refusal('profile_not_draft', 409, { status: x.status });
        const at = tx.now().toISOString();
        if (!await tx.update('templeProfiles', x.id, { status: 'draft' }, { status: 'submitted', submittedAt: at, history: [...x.history, entry(op.actor.personId, at, 'submitted')] } as never)) throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', own(t), x.id, facts(x)));
        return { profile: view({ ...x, status: 'submitted', submittedAt: at }), replayed: false };
      });
    },
    // A Ministry registry approver with jurisdiction, other than the drafter (RG-2), publishes or rejects a submitted version.
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.identity.decide');
      const { p, t } = await load(op, body.profile);
      const s = await settings(op, t);
      const authority = core.decide(op, 'registry.approve', ministry(t), { initiatorPersonId: s.identityApproverIndependent ? p.draftedBy : 'registry:none', amountMinor: 0 });
      if (!authority) {
        const self = p.draftedBy === op.actor.personId && core.decide(op, 'registry.approve', ministry(t), { initiatorPersonId: 'registry:other', amountMinor: 0 });
        return refuse(op, self ? 'approver_not_independent' : 'permission_denied', 403, own(t), p.id);
      }
      const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome as 'approved' | 'rejected' : null, note = text(body.note, 5, 300);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, own(t), p.id);
      return guarded(op, own(t), p.id, async tx => {
        const x = (await tx.get('templeProfiles', p.id))!;
        if (x.status !== 'submitted') { if (x.decision?.by === op.actor.personId && x.decision.outcome === outcome) return { profile: view(x), replayed: true }; throw new Refusal('profile_not_submitted', 409, { status: x.status }); }
        if (sha(canonical(x.content)) !== x.sha256) throw new Refusal('profile_tampered', 409);
        const at = tx.now().toISOString();
        const decision = { by: op.actor.personId, role: op.actor.assignment?.role ?? 'unknown', at, outcome: outcome!, note: note!, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) };
        let next;
        if (outcome === 'approved') next = await publish(tx, x, { decision }, op.actor.personId, at);
        else {
          if (!await tx.update('templeProfiles', x.id, { status: 'submitted' }, { status: 'rejected', decision, history: [...x.history, entry(op.actor.personId, at, 'rejected')] } as never, ['openKey'])) throw new Refusal('concurrent_change', 409);
          next = { ...x, status: 'rejected' as const, decision };
        }
        await tx.append(event(op, 'allowed', own(t), x.id, { ...facts(x), outcome: outcome!, draftedBy: x.draftedBy, noteChars: note!.length, ...(x.rollbackOf ? { rollbackOf: x.rollbackOf.version } : {}) }, 'registry.identity.' + (outcome === 'approved' ? 'publish' : 'reject')));
        return { profile: view(next as TempleProfile), replayed: false };
      });
    },
    // Roll back: a new version with the content of an earlier published version. With RG-2's approval it waits for the approver; without it, a
    // Ministry registry approver publishes it at once.
    async rollback(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'registry.identity.rollback');
      const a = op.actor.assignment;
      const named = typeof body.temple === 'string' ? body.temple : a?.institution;
      const t = named && /^[a-z0-9-]{3,64}$/.test(named) ? await options.registry.temple(named) : null;
      if (!t) return refuse(op, 'temple_not_found', 404);
      const temple = can(op, 'temple.publish', own(t)), approver = !!core.decide(op, 'registry.approve', ministry(t), { initiatorPersonId: 'registry:none', amountMinor: 0 });
      if (!temple && !approver) return refuse(op, 'permission_denied', 403, own(t), t.id);
      const s = await settings(op, t), requestKey = keyOf(body), reason = text(body.reason, 10, 300);
      const version = typeof body.version === 'number' ? body.version : typeof body.version === 'string' && /^\d{1,6}$/.test(body.version) ? Number(body.version) : null;
      if (!requestKey || !reason || !version) return refuse(op, !requestKey ? 'request_key_required' : !reason ? 'reason_required' : 'invalid_version', 400, own(t), t.id);
      return guarded(op, own(t), t.id, async tx => {
        const [seen] = await tx.find('templeProfiles', { institution: t.id, requestKey: requestKey! });
        if (seen) { if (seen.draftedBy !== op.actor.personId || seen.rollbackOf?.version !== version) throw new Refusal('request_key_reused', 409); return { profile: view(seen), replayed: true }; }
        const [target] = await tx.find('templeProfiles', { institution: t.id, version: version! });
        if (!target || (target.status !== 'superseded' && target.status !== 'published')) throw new Refusal('version_not_published', 409);
        if (target.status === 'published') throw new Refusal('version_is_current', 409);
        const missing = s.languages.filter(l => !target.content.names[l]);
        if (missing.length) throw new Refusal('translation_missing', 409, { languages: missing.join(',') });
        const at = tx.now().toISOString(), next = await tx.nextNumber(t.id, 'RG-ID');
        const p: TempleProfile = { id: randomUUID(), institution: t.id, jurisdiction: t.jurisdiction, stateScope: t.stateScope, version: next, requestKey: requestKey!, openKey: t.id, status: 'submitted', languages: target.languages,
          content: target.content, sha256: target.sha256, draftedBy: op.actor.personId, draftedAt: at, submittedAt: at, rollbackOf: { version: version!, reason: reason! }, history: [entry(op.actor.personId, at, 'rollback_proposed')], ...synthetic(op) };
        if (await tx.insert('templeProfiles', p) === 'duplicate') throw new Refusal('identity_draft_open', 409);
        let out: TempleProfile = p;
        if (!s.rollbackNeedsApproval && approver) out = await publish(tx, p, {}, op.actor.personId, at) as TempleProfile;
        await tx.append(event(op, 'allowed', own(t), p.id, { ...facts(p), rollbackOf: version!, published: out.status === 'published', reasonChars: reason!.length }));
        return { profile: view(out), replayed: false };
      });
    },
    // The versions of one temple: its own staff (temple.publish or temple readers) or Ministry registry officers with jurisdiction.
    async versions(session: string, templeId?: unknown) {
      const op = await operation(session, 'registry.identity.read');
      const a = op.actor.assignment;
      if (!a) return refuse(op, 'assignment_required', 403);
      const mine = await options.registry.temple(a.institution);
      let t: TempleRecord, as: 'temple' | 'ministry';
      if (mine) {
        if (!can(op, 'temple.publish', own(mine)) && !can(op, 'temple.operations.read', own(mine), readAs(op))) return refuse(op, 'permission_denied', 403, own(mine), mine.id);
        t = mine; as = 'temple';
      } else {
        const named = typeof templeId === 'string' && /^[a-z0-9-]{3,64}$/.test(templeId) ? await options.registry.temple(templeId) : null;
        if (!named) return refuse(op, 'temple_not_found', 404);
        if (!['registry.propose', 'registry.approve'].some(p => core.decide(op, p, ministry(named), readAs(op)))) return refuse(op, 'permission_denied', 403, own(named), named.id);
        t = named; as = 'ministry';
      }
      const s = (await registryFamily.forDistrict(store, t.stateScope, t.jurisdiction, production)).settings as RegistrySettings;
      const list = (await store.find('templeProfiles', { institution: t.id }, 500)).sort((x, y) => y.version - x.version);
      await store.record(event(op, 'allowed', own(t), t.id, { viewer: as, versions: list.length }));
      const approver = as === 'ministry' && !!core.decide(op, 'registry.approve', ministry(t), { initiatorPersonId: 'registry:none', amountMinor: 0 });
      return { temple: { id: t.id, name: t.name, registryCode: t.registryCode, jurisdiction: t.jurisdiction }, viewer: as, personId: op.actor.personId, languages: s.languages, languageLabels,
        current: list.find(x => x.status === 'published') ? view(list.find(x => x.status === 'published')!) : null, versions: list.map(view),
        logo: as === 'temple' ? await store.get('templeLogos', t.id).then(l => l ? { version: l.version, size: l.size, uploadedAt: l.uploadedAt, uploadedBy: l.uploadedBy,
          previous: (l.previous ?? []).map(x => ({ version: x.version, size: x.size, uploadedAt: x.uploadedAt, uploadedBy: x.uploadedBy })) } : null) : null,
        can: { draft: as === 'temple' && can(op, 'temple.publish', own(t)), decide: approver, rollback: (as === 'temple' && can(op, 'temple.publish', own(t))) || approver } };
    },
    // The temple's logo for its printed receipts (executive officer, own temple). PNG or JPEG, up to 1 MB; the new one replaces the old.
    async setLogo(session: string, declaredType: string, data: Buffer) {
      const op = await operation(session, 'registry.logo.upload');
      const t = await ownTemple(op);
      const png = data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), jpg = data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
      if (!data.length || data.length > 1024 * 1024) return refuse(op, 'logo_size', 400, own(t), t.id, { maxBytes: 1024 * 1024 });
      if (!(png || jpg) || declaredType !== (png ? 'image/png' : 'image/jpeg')) return refuse(op, 'logo_type', 415, own(t), t.id);
      const digest = createHash('sha256').update(data).digest('hex');
      return guarded(op, own(t), t.id, async tx => {
        const at = tx.now().toISOString(), cur = await tx.get('templeLogos', t.id);
        if (cur?.sha256 === digest) return { version: cur.version, replayed: true };
        const replaced = cur ? [...(cur.previous ?? []), { version: cur.version, contentType: cur.contentType, size: cur.size, sha256: cur.sha256, data: cur.data, uploadedBy: cur.uploadedBy, uploadedAt: cur.uploadedAt }].slice(-5) : undefined;
        const next = { ...(replaced ? { previous: replaced } : {}), institution: t.id, jurisdiction: t.jurisdiction, version: (cur?.version ?? 0) + 1, contentType: png ? 'image/png' as const : 'image/jpeg' as const, size: data.length, sha256: digest, data: data.toString('base64'), uploadedBy: op.actor.personId, uploadedAt: at };
        if (cur) { if (!await tx.update('templeLogos', t.id, { version: cur.version }, next as never)) throw new Refusal('concurrent_change', 409); }
        else if (await tx.insert('templeLogos', { id: t.id, ...next, ...synthetic(op) }) === 'duplicate') throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', own(t), t.id, { logo: next.version, size: data.length, sha256: digest }));
        return { version: next.version, replayed: false };
      });
    },
    // The logo of the signed-in person's own temple, for the receipt print; null when none was uploaded.
    async logo(session: string, version?: number) {
      const op = await operation(session, 'registry.logo.read');
      const a = op.actor.assignment;
      if (!a) return null;
      const current = await store.get('templeLogos', a.institution);
      const l = version && current && version !== current.version ? (current.previous ?? []).find(x => x.version === version) : current;
      return l ? { contentType: l.contentType, body: Buffer.from(l.data, 'base64'), version: l.version, uploadedAt: l.uploadedAt } : null;
    },
    // The logo of a named temple for anyone who may read that temple's identity (its staff, or a Ministry officer with jurisdiction), so the
    // Ministry and the temple see the same image. null when none was uploaded.
    async logoOf(session: string, templeId: unknown, version?: number) {
      const op = await operation(session, 'registry.logo.read');
      const a = op.actor.assignment;
      const t = typeof templeId === 'string' && /^[a-z0-9-]{3,64}$/.test(templeId) ? await options.registry.temple(templeId) : null;
      if (!a || !t) return refuse(op, 'temple_not_found', 404);
      const staff = a.institution === t.id && (can(op, 'temple.publish', own(t)) || can(op, 'temple.operations.read', own(t), readAs(op)));
      const ministryReader = ['registry.propose', 'registry.approve'].some(p => core.decide(op, p, ministry(t), readAs(op)));
      if (!staff && !ministryReader) return refuse(op, 'permission_denied', 403, own(t), t.id);
      const current = await store.get('templeLogos', t.id);
      const l = version && current && version !== current.version ? (current.previous ?? []).find(x => x.version === version) : current;
      return l ? { contentType: l.contentType, body: Buffer.from(l.data, 'base64'), version: l.version } : null;
    },
    // Public: the published identity (no session); null when none is published.
    async publicProfile(templeId: string) {
      const t = /^[a-z0-9-]{3,64}$/.test(templeId) ? await options.registry.temple(templeId) : null;
      if (!t) return null;
      const p = (await store.find('templeProfiles', { institution: t.id, status: 'published' }))[0];
      return p ? { temple: t.id, registryCode: t.registryCode, ...itmsIdentity(t), version: p.version, publishedOn: p.publishedAt!.slice(0, 10), languages: p.languages, content: p.content, sha256: p.sha256 } : null;
    },
  };
}
export type TempleIdentity = ReturnType<typeof makeTempleIdentity>;

// The registered English and Kannada names (registry record) against the identity content: returns the form field that differs, if any.
// Temples without a profiled registry record (older fixtures) have no registered names to compare.
export function registeredNameMismatch(t: { names?: { official_en?: string; official_kn?: string } }, content: { names: Record<string, string> }) {
  if (t.names?.official_en && content.names.en !== undefined && content.names.en.trim() !== t.names.official_en.trim()) return 'name_en';
  if (t.names?.official_kn && content.names.kn !== undefined && content.names.kn.trim() !== t.names.official_kn.trim()) return 'name_kn';
  return null;
}
