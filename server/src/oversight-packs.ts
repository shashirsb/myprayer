// Government oversight (module 18) follow-up, M18-02 (pre-GCP batch 7): sealed monthly oversight packs, public aggregate disclosures and the
// review of privileged oversight access. Rules OP-1 … OP-3 (src/oversight-packs-policy.ts), all provisional.
//
//   pack:        prepared for one district and one ended month from the records (counts only) ──► sealed with SHA-256 ──► released by a different
//                officer holding the approval power under an instrument ──► never changed; a corrected pack supersedes it with a reason.
//   disclosure:  drawn from a released pack, small counts suppressed, exports and people never included ──► published after an independent
//                approval ──► readable by anyone at /oversight-disclosures/<id> ──► withdrawable with a reason (the page then says so).
//   review:      every Ministry assignment in the district that can act on, close or export oversight records, with its use in the window from the
//                evidence chain and the findings OP-3 names ──► each holder retained or recommended for removal by someone who is not that holder.
import { createHash, randomUUID } from 'node:crypto';
import { entry } from './governance.ts';
import { Refusal, addDays, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityTx, OvAccessReview, OvDisclosure, OvPack } from './hospitality-store.ts';
import type { Operation } from './fund-core.ts';
import type { OversightContext } from './oversight-flags.ts';
import { oversightPolicy } from './oversight-policy.ts';
import { oversightPackFamily } from './oversight-packs-policy.ts';
import type { OversightPackSettings } from './oversight-packs-policy.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import type { Assignment } from './roles.ts';
import { istDay } from './settlement.ts';

const P = oversightPolicy.permissions;
const PRIVILEGES = [P.act, P.close, P.exportRequest, P.exportApprove];
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const canonical = (v: unknown): string => Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ':' + canonical((v as Record<string, unknown>)[k])).join(',') + '}' : JSON.stringify(v ?? null);
const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/;
const lastDay = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const current = (a: Assignment, at: Date) => !a.revoked && new Date(a.validFrom) <= at && (!a.validUntil || new Date(a.validUntil) > at);
type Kind = 'ovPacks' | 'ovDisclosures' | 'ovAccessReviews';
type Doc = OvPack | OvDisclosure | OvAccessReview;

export function makeOversightPacks(ctx: OversightContext) {
  const { core, store, options, production, scopeOf, minCan, ministryPlace, templeOf, readsAsMinistry, operation, event, refuse, guarded, synthetic, role, readAs } = ctx;
  const rec = (x: { stateScope: string; scopeJurisdiction: string }) => ({ stateScope: x.stateScope, jurisdiction: x.scopeJurisdiction });
  const place = (x: { stateScope: string; scopeJurisdiction: string }) => ministryPlace(rec(x));
  const settingsOf = (x: { stateScope: string; jurisdiction: string }) => oversightPackFamily.forDistrict(store, x.stateScope, x.jurisdiction, production);
  async function gate(op: Operation, x: { stateScope: string; jurisdiction: string }) {
    const s = await settingsOf(x);
    if (production && !s.productionReady) return refuse(op, 'oversight_pack_rules_pending', 409, ministryPlace(x), x.stateScope, { missing: s.missing.join(',') });
    return s.settings as OversightPackSettings;
  }
  // The district an officer acts for: their own, or (at state level) the one named.
  async function districtOf(op: Operation, body: Record<string, unknown>, perms: string[]) {
    const scope = scopeOf(op, perms);
    if (!scope) return refuse(op, 'permission_denied', 403);
    const named = typeof body.jurisdiction === 'string' && /^[a-z0-9-]{3,64}$/.test(body.jurisdiction) ? body.jurisdiction : null;
    if (scope.jurisdiction && named && named !== scope.jurisdiction) return refuse(op, 'permission_denied', 403);
    const jurisdiction = scope.jurisdiction ?? named;
    if (!jurisdiction) return refuse(op, 'jurisdiction_required', 400);
    return { stateScope: scope.stateScope, jurisdiction };
  }
  const keyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
  async function numberFor(tx: HospitalityTx, stateScope: string, district: string, series: string) {
    const seq = await tx.nextNumber(stateScope, 'OP-' + series);
    return { seq, number: `${district}/${series}/${String(seq).padStart(6, '0')}` };
  }
  async function bump<K extends Kind>(tx: HospitalityTx, kind: K, doc: Doc, set: Record<string, unknown>, history: ReturnType<typeof entry> | null, unset?: string[]) {
    const next = { ...set, version: doc.version + 1, ...(history ? { history: [...doc.history, history] } : {}) };
    if (!await tx.update(kind, doc.id, { version: doc.version }, next as never, unset)) throw new Refusal('concurrent_change', 409);
    return { ...doc, ...next } as unknown as K extends 'ovPacks' ? OvPack : K extends 'ovDisclosures' ? OvDisclosure : OvAccessReview;
  }
  async function load<K extends Kind>(kind: K, id: unknown) {
    return (typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null) as (K extends 'ovPacks' ? OvPack : K extends 'ovDisclosures' ? OvDisclosure : OvAccessReview) | null;
  }
  // Readers of packs and reviews: Ministry readers of the district and holders of the export powers there.
  const reads = (op: Operation, r: { stateScope: string; jurisdiction: string }) => readsAsMinistry(op, r)
    || !!minCan(op, P.exportRequest, r, readAs(op)) || !!minCan(op, P.exportApprove, r, readAs(op));
  // An approval by someone other than the preparer (when the rule says so), under a current instrument.
  function approverOf(op: Operation, r: { stateScope: string; jurisdiction: string }, preparer: string, independent: boolean) {
    const authority = minCan(op, P.exportApprove, r, { initiatorPersonId: independent ? preparer : 'oversight:none', amountMinor: 0 });
    if (authority) return { authority };
    if (independent && preparer === op.actor.personId && minCan(op, P.exportApprove, r, { initiatorPersonId: 'lookup:other', amountMinor: 0 })) return { refused: 'approver_not_independent' };
    return { refused: 'permission_denied' };
  }

  // ---- The month's figures for one district, from the records (OP-1). Counts only; no free text and no people. ----
  async function figures(stateScope: string, district: string, month: string, sections: string[]) {
    const from = month + '-01', to = lastDay(month), inMonth = (iso?: string) => !!iso && istDay(new Date(iso)) >= from && istDay(new Date(iso)) <= to;
    const dayIn = (day?: string) => !!day && day >= from && day <= to;
    const where = { stateScope, jurisdiction: district };
    const flags = await store.find('ovFlags', where, 20000), steps = await store.find('ovRemediations', where, 20000), visits = await store.find('ovVisits', where, 20000);
    const closedBy = (f: typeof flags[number]) => f.closure ? istDay(new Date(f.closure.at)) : null;
    const liveAtEnd = (f: typeof flags[number]) => f.detectedOn <= to && (!f.closure || closedBy(f)! > to);
    const out: Record<string, unknown> = { stateScope, district, month, from, to, sections };
    if (sections.includes('flags')) {
      const kinds = [...new Set(flags.map(f => f.kind))].sort();
      out.flags = { raised: flags.filter(f => dayIn(f.detectedOn)).length, closed: flags.filter(f => f.closure?.outcome === 'resolved' && inMonth(f.closure.at)).length,
        dismissed: flags.filter(f => f.closure?.outcome === 'dismissed' && inMonth(f.closure.at)).length, liveAtEnd: flags.filter(liveAtEnd).length,
        highLiveAtEnd: flags.filter(f => liveAtEnd(f) && f.severity === 'high').length, escalations: flags.reduce((n, f) => n + f.escalations.filter(x => inMonth(x.at)).length, 0),
        overdueResponseAtEnd: flags.filter(f => liveAtEnd(f) && f.responseDueOn < to && !f.responses.some(r => istDay(new Date(r.at)) <= to)).length,
        byKind: kinds.map(kind => ({ kind, raised: flags.filter(f => f.kind === kind && dayIn(f.detectedOn)).length, liveAtEnd: flags.filter(f => f.kind === kind && liveAtEnd(f)).length,
          closed: flags.filter(f => f.kind === kind && !!f.closure && inMonth(f.closure.at)).length })) };
    }
    if (sections.includes('remediation')) {
      const openAtEnd = (r: typeof steps[number]) => istDay(new Date(r.createdAt)) <= to && (!r.verification || istDay(new Date(r.verification.at)) > to);
      out.remediation = { set: steps.filter(r => inMonth(r.createdAt)).length, verified: steps.filter(r => inMonth(r.verification?.at)).length, openAtEnd: steps.filter(openAtEnd).length,
        overdueAtEnd: steps.filter(r => openAtEnd(r) && r.dueOn < to).length, visitsScheduled: visits.filter(x => inMonth(x.scheduledAt)).length,
        visitsDone: visits.filter(x => x.status === 'done' && inMonth(x.recordedAt)).length, visitsMissed: visits.filter(x => x.status === 'missed' && dayIn(x.scheduledOn)).length,
        visitsUnsatisfactory: visits.filter(x => x.outcome === 'unsatisfactory' && inMonth(x.recordedAt)).length };
    }
    if (sections.includes('exports')) {
      const exports = (await store.find('ovExports', { stateScope }, 20000)).filter(x => x.scopeJurisdiction === district);
      out.exports = { requested: exports.filter(x => inMonth(x.requestedAt)).length, approved: exports.filter(x => x.decision?.outcome === 'approved' && inMonth(x.decision.at)).length,
        rejected: exports.filter(x => x.decision?.outcome === 'rejected' && inMonth(x.decision.at)).length, downloads: exports.reduce((n, x) => n + x.downloads.filter(d => inMonth(d.at)).length, 0) };
    }
    if (sections.includes('temples')) {
      const ids = [...new Set(flags.map(f => f.institution))];
      const rows = [];
      for (const id of ids) { const mine = flags.filter(f => f.institution === id), t = await templeOf(id);
        rows.push({ temple: t?.registryCode ?? id, name: t?.name ?? id, raised: mine.filter(f => dayIn(f.detectedOn)).length, liveAtEnd: mine.filter(liveAtEnd).length, closed: mine.filter(f => !!f.closure && inMonth(f.closure.at)).length }); }
      out.temples = rows.filter(r => r.raised || r.liveAtEnd || r.closed).sort((a, b) => a.temple.localeCompare(b.temple));
    }
    return out;
  }
  // Every path whose value differs between two figure sets (for the drift check of a released pack).
  function differences(a: unknown, b: unknown, path = ''): string[] {
    if (canonical(a) === canonical(b)) return [];
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
      const keys = [...new Set([...Object.keys(a as object), ...Object.keys(b as object)])].sort();
      return keys.flatMap(k => differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], path ? path + '.' + k : k));
    }
    return [path || '.'];
  }
  // OP-2: counts above zero and below the threshold become "<N"; exports never appear; temples only if the rule says so.
  function disclose(content: Record<string, unknown>, s: OversightPackSettings) {
    let suppressed = 0;
    const mask = (v: unknown): unknown => typeof v === 'number' ? (v > 0 && v < s.suppressBelow ? (suppressed++, '<' + s.suppressBelow) : v)
      : Array.isArray(v) ? v.map(mask) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mask(x)])) : v;
    const figures: Record<string, unknown> = {};
    if (content.flags) { const { byKind, ...rest } = content.flags as Record<string, unknown>; figures.flags = { ...mask(rest) as object, byKind: mask(byKind) }; }
    if (content.remediation) figures.remediation = mask(content.remediation);
    if (s.disclosureShowsTemples && content.temples) figures.temples = (content.temples as Record<string, unknown>[]).map(({ temple, name, ...n }) => ({ temple, name, ...mask(n) as object }));
    return { figures, suppressed };
  }
  const packView = (x: OvPack, withContent = false) => { const { content, monthKey: _k, prepKey: _p, ...rest } = x; return { ...rest, ...(withContent ? { figures: JSON.parse(content) } : {}) }; };
  const disclosureView = (x: OvDisclosure, withContent = false) => { const { content, ...rest } = x; return { ...rest, ...(withContent ? { figures: JSON.parse(content) } : {}) }; };
  const packFacts = (x: OvPack) => ({ pack: x.id, packNumber: x.number, month: x.month, district: x.scopeJurisdiction, sha256: x.sha256 });

  // ---- Privileged access in a district, with use from the evidence chain (OP-3). ----
  async function privilegedItems(stateScope: string, district: string, at: Date, s: OversightPackSettings, windowFrom: string) {
    const staff = options.workforce ? await options.workforce(stateScope) : [];
    const chain = options.evidenceLog ? (await options.evidenceLog.all()).filter(e => e.at >= windowFrom + 'T00:00:00' && e.action.startsWith('oversight.') && e.outcome === 'allowed') : [];
    const people = new Map<string, { roles: Set<string>; privileges: Set<string> }>();
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== stateScope || assignmentWorkspace(a.role) !== 'ministry' || !current(a, at) || (a.jurisdiction && a.jurisdiction !== district)) continue;
        const held = grantedPermissions(a).filter(p => PRIVILEGES.includes(p));
        if (!held.length) continue;
        const p = people.get(account.personId) ?? { roles: new Set(), privileges: new Set() };
        p.roles.add(a.role + (a.jurisdiction ? '@' + a.jurisdiction : '@state')); held.forEach(x => p.privileges.add(x)); people.set(account.personId, p);
      }
    }
    return [...people].sort(([a], [b]) => a.localeCompare(b)).map(([personId, p]) => {
      const mine = chain.filter(e => e.actor === personId && (e.jurisdiction === district || (e.detail as Record<string, unknown> | undefined)?.district === district));
      const count = (action: string) => mine.filter(e => e.action === action).length;
      const approvals = mine.filter(e => e.action === 'oversight.export.approve');
      const perRequester = new Map<string, number>();
      for (const e of approvals) { const r = String((e.detail as Record<string, unknown> | undefined)?.requestedBy ?? ''); if (r) perRequester.set(r, (perRequester.get(r) ?? 0) + 1); }
      const usage = { exportsRequested: count('oversight.export.request'), exportsApproved: approvals.length, exportsRejected: count('oversight.export.reject'), downloads: count('oversight.export.download'),
        flagsClosed: count('oversight.flag.close'), flagsRead: count('oversight.flag.read'), otherActions: mine.length, maxApprovalsOfOneRequester: Math.max(0, ...perRequester.values()) };
      const findings: string[] = [];
      if (usage.downloads >= s.downloadAlert) findings.push('many_downloads');
      if (usage.maxApprovalsOfOneRequester >= s.sameRequesterAlert) findings.push('repeated_approvals_of_one_requester');
      if (s.dormantIsFinding && mine.length === 0) findings.push('unused_privilege');
      return { ref: 'H' + sha(personId + '|' + district).slice(0, 12), personId, roles: [...p.roles].sort(), privileges: [...p.privileges].sort(), usage, findings };
    });
  }

  return {
    async preparePack(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.pack.prepare');
      const d = await districtOf(op, body, [P.exportRequest]);
      if (!minCan(op, P.exportRequest, d)) return refuse(op, 'permission_denied', 403, ministryPlace(d));
      const s = await gate(op, d), today = istDay(op.at);
      const month = typeof body.month === 'string' && monthPattern.test(body.month) ? body.month : null, requestKey = keyOf(body);
      if (!requestKey || !month) return refuse(op, !requestKey ? 'request_key_required' : 'invalid_month', 400, ministryPlace(d));
      if (today < addDays(lastDay(month), s.packFromDay)) return refuse(op, 'month_not_ended', 409, ministryPlace(d), d.stateScope, { month, from: addDays(lastDay(month), s.packFromDay) });
      const supersedes = body.supersedes === undefined || body.supersedes === '' ? null : await load('ovPacks', body.supersedes);
      const reason = text(body.reason, 10, 500);
      if (body.supersedes && (!supersedes || supersedes.stateScope !== d.stateScope || supersedes.scopeJurisdiction !== d.jurisdiction || supersedes.month !== month)) return refuse(op, 'pack_not_found', 404, ministryPlace(d));
      if (supersedes && supersedes.status !== 'released') return refuse(op, 'pack_not_released', 409, ministryPlace(d), supersedes.id);
      if (supersedes && !reason) return refuse(op, 'reason_required', 400, ministryPlace(d), supersedes.id);
      const content = canonical(await figures(d.stateScope, d.jurisdiction, month, s.packSections));
      return guarded(op, ministryPlace(d), d.stateScope, async tx => {
        const [seen] = await tx.find('ovPacks', { stateScope: d.stateScope, requestKey });
        if (seen) { if (seen.preparedBy !== op.actor.personId || seen.month !== month || seen.scopeJurisdiction !== d.jurisdiction) throw new Refusal('request_key_reused', 409); return { pack: packView(seen, true), replayed: true }; }
        const open = (await tx.find('ovPacks', { stateScope: d.stateScope, month })).filter(x => x.scopeJurisdiction === d.jurisdiction && x.status === 'prepared');
        if (open.length) throw new Refusal('pack_in_preparation', 409, { pack: open[0].number });
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, d.stateScope, d.jurisdiction, 'PACK');
        const x: OvPack = { id: randomUUID(), number, seq, stateScope: d.stateScope, scopeJurisdiction: d.jurisdiction, month, requestKey, ...(supersedes ? {} : { monthKey: [d.stateScope, d.jurisdiction, month].join(':') }),
          prepKey: [d.stateScope, d.jurisdiction, month].join(':'),
          status: 'prepared', preparedBy: op.actor.personId, preparedRole: role(op), preparedAt: at, sections: s.packSections, content, sha256: sha(content), bytes: Buffer.byteLength(content),
          ...(supersedes ? { supersedes: { packId: supersedes.id, number: supersedes.number, reason: reason! } } : {}), version: 1, history: [entry(op.actor.personId, at, 'prepared')], ...synthetic(op) };
        if (await tx.insert('ovPacks', x) === 'duplicate') throw new Refusal(supersedes ? 'pack_in_preparation' : 'pack_exists', 409, { month });
        await tx.append(event(op, 'allowed', place(x), x.id, { ...packFacts(x), bytes: x.bytes, supersedes: supersedes?.number ?? '' }));
        return { pack: packView(x, true), replayed: false };
      });
    },
    async decidePack(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.pack.decide');
      const doc = await load('ovPacks', body.pack);
      if (!doc) return refuse(op, 'pack_not_found', 404);
      const s = await gate(op, rec(doc));
      const who = approverOf(op, rec(doc), doc.preparedBy, s.packApproverIndependent);
      if ('refused' in who) return refuse(op, who.refused!, 403, place(doc), doc.id);
      const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome : null, note = text(body.note, 5, 500);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place(doc), doc.id);
      return guarded(op, place(doc), doc.id, async tx => {
        const x = (await tx.get('ovPacks', doc.id))!;
        if (x.status !== 'prepared') { if (x.decision?.by === op.actor.personId && x.decision.outcome === outcome) return { pack: packView(x), replayed: true }; throw new Refusal('pack_already_decided', 409, { status: x.status }); }
        if (sha(x.content) !== x.sha256) throw new Refusal('pack_tampered', 409);
        const at = tx.now().toISOString(), decision = { by: op.actor.personId, role: role(op), at, outcome: outcome!, note: note!, ...(who.authority!.authorityReference ? { authorityReference: who.authority!.authorityReference } : {}) };
        let next;
        if (outcome === 'approved' && x.supersedes) {
          const old = (await tx.get('ovPacks', x.supersedes.packId))!;
          if (old.status !== 'released') throw new Refusal('pack_not_released', 409);
          await bump(tx, 'ovPacks', old, { status: 'superseded', supersededBy: x.id }, entry(op.actor.personId, at, 'superseded', { by: x.number }), ['monthKey']);
          next = await bump(tx, 'ovPacks', x, { status: 'released', decision, monthKey: old.monthKey }, entry(op.actor.personId, at, 'released'), ['prepKey']);
        } else next = await bump(tx, 'ovPacks', x, { status: outcome === 'approved' ? 'released' : 'rejected', decision }, entry(op.actor.personId, at, outcome!), outcome === 'rejected' ? ['monthKey', 'prepKey'] : ['prepKey']);
        await tx.append(event(op, 'allowed', place(x), x.id, { ...packFacts(x), outcome: outcome!, preparedBy: x.preparedBy, noteChars: note!.length }, 'oversight.pack.' + (outcome === 'approved' ? 'release' : 'reject')));
        return { pack: packView(next), replayed: false };
      });
    },
    // The sealed figures, the checksum check, and the paths whose values differ now from what was sealed (late or back-dated records).
    async pack(session: string, id: string) {
      const op = await operation(session, 'oversight.pack.read');
      const doc = await load('ovPacks', id);
      if (!doc) return refuse(op, 'pack_not_found', 404);
      if (!reads(op, rec(doc))) return refuse(op, 'permission_denied', 403, place(doc), doc.id);
      const sealed = sha(doc.content) === doc.sha256;
      const now = await figures(doc.stateScope, doc.scopeJurisdiction, doc.month, doc.sections);
      const drift = sealed ? differences(JSON.parse(doc.content), JSON.parse(canonical(now))) : [];
      await store.record(event(op, 'allowed', place(doc), doc.id, { ...packFacts(doc), sealed, drift: drift.length }));
      const s = (await settingsOf(rec(doc))).settings as OversightPackSettings;
      return { pack: packView(doc, true), integrity: { sealed, sha256: doc.sha256, drift }, personId: op.actor.personId,
        can: { decide: doc.status === 'prepared' && !('refused' in approverOf(op, rec(doc), doc.preparedBy, s.packApproverIndependent)), disclose: doc.status === 'released' && !!minCan(op, P.exportRequest, rec(doc)),
          supersede: doc.status === 'released' && !!minCan(op, P.exportRequest, rec(doc)) } };
    },

    async prepareDisclosure(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.disclosure.prepare');
      const pack = await load('ovPacks', body.pack);
      if (!pack) return refuse(op, 'pack_not_found', 404);
      if (!minCan(op, P.exportRequest, rec(pack)) || !scopeOf(op, [P.exportRequest])) return refuse(op, 'permission_denied', 403, place(pack), pack.id);
      const s = await gate(op, rec(pack)), requestKey = keyOf(body);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place(pack), pack.id);
      if (pack.status !== 'released') return refuse(op, 'pack_not_released', 409, place(pack), pack.id);
      if (sha(pack.content) !== pack.sha256) return refuse(op, 'pack_tampered', 409, place(pack), pack.id);
      const { figures: shown, suppressed } = disclose(JSON.parse(pack.content), s);
      const content = canonical({ district: pack.scopeJurisdiction, month: pack.month, pack: pack.number, packSha256: pack.sha256, suppressBelow: s.suppressBelow, figures: shown });
      return guarded(op, place(pack), pack.id, async tx => {
        const [seen] = await tx.find('ovDisclosures', { stateScope: pack.stateScope, requestKey });
        if (seen) { if (seen.preparedBy !== op.actor.personId || seen.packId !== pack.id) throw new Refusal('request_key_reused', 409); return { disclosure: disclosureView(seen, true), replayed: true }; }
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, pack.stateScope, pack.scopeJurisdiction, 'DISC');
        const x: OvDisclosure = { id: randomUUID(), number, seq, stateScope: pack.stateScope, scopeJurisdiction: pack.scopeJurisdiction, month: pack.month, packId: pack.id, packNumber: pack.number, packSha256: pack.sha256,
          requestKey, status: 'drafted', preparedBy: op.actor.personId, preparedRole: role(op), preparedAt: at, content, sha256: sha(content), suppressed, suppressBelow: s.suppressBelow, version: 1,
          history: [entry(op.actor.personId, at, 'drafted')], ...synthetic(op) };
        if (await tx.insert('ovDisclosures', x) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place(x), x.id, { disclosure: x.id, disclosureNumber: number, pack: pack.number, month: x.month, district: x.scopeJurisdiction, suppressed, sha256: x.sha256 }));
        return { disclosure: disclosureView(x, true), replayed: false };
      });
    },
    async decideDisclosure(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.disclosure.decide');
      const doc = await load('ovDisclosures', body.disclosure);
      if (!doc) return refuse(op, 'disclosure_not_found', 404);
      const s = await gate(op, rec(doc));
      const who = approverOf(op, rec(doc), doc.preparedBy, s.disclosureApproverIndependent);
      if ('refused' in who) return refuse(op, who.refused!, 403, place(doc), doc.id);
      const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome : null, note = text(body.note, 5, 500);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place(doc), doc.id);
      return guarded(op, place(doc), doc.id, async tx => {
        const x = (await tx.get('ovDisclosures', doc.id))!;
        if (x.status !== 'drafted') { if (x.decision?.by === op.actor.personId && x.decision.outcome === outcome) return { disclosure: disclosureView(x), replayed: true }; throw new Refusal('disclosure_already_decided', 409, { status: x.status }); }
        const pack = (await tx.get('ovPacks', x.packId))!;
        if (outcome === 'approved' && pack.status !== 'released') throw new Refusal('pack_not_released', 409, { status: pack.status });
        const at = tx.now().toISOString();
        const next = await bump(tx, 'ovDisclosures', x, { status: outcome === 'approved' ? 'published' : 'rejected', decision: { by: op.actor.personId, role: role(op), at, outcome: outcome!, note: note!,
          ...(who.authority!.authorityReference ? { authorityReference: who.authority!.authorityReference } : {}) }, ...(outcome === 'approved' ? { publishedAt: at } : {}) }, entry(op.actor.personId, at, outcome === 'approved' ? 'published' : 'rejected'));
        await tx.append(event(op, 'allowed', place(x), x.id, { disclosure: x.id, disclosureNumber: x.number, outcome: outcome!, preparedBy: x.preparedBy, sha256: x.sha256 }, 'oversight.disclosure.' + (outcome === 'approved' ? 'publish' : 'reject')));
        return { disclosure: disclosureView(next), replayed: false };
      });
    },
    async withdrawDisclosure(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.disclosure.withdraw');
      const doc = await load('ovDisclosures', body.disclosure);
      if (!doc) return refuse(op, 'disclosure_not_found', 404);
      const allowed = (doc.preparedBy === op.actor.personId && !!minCan(op, P.exportRequest, rec(doc))) || !!minCan(op, P.exportApprove, rec(doc), { initiatorPersonId: 'oversight:none', amountMinor: 0 });
      if (!allowed) return refuse(op, 'permission_denied', 403, place(doc), doc.id);
      const note = text(body.note, 10, 500);
      if (!note) return refuse(op, 'note_required', 400, place(doc), doc.id);
      return guarded(op, place(doc), doc.id, async tx => {
        const x = (await tx.get('ovDisclosures', doc.id))!;
        if (x.status === 'withdrawn') return { disclosure: disclosureView(x), replayed: true };
        if (x.status !== 'published') throw new Refusal('disclosure_not_published', 409, { status: x.status });
        const at = tx.now().toISOString();
        const next = await bump(tx, 'ovDisclosures', x, { status: 'withdrawn', withdrawn: { by: op.actor.personId, at, note: note! } }, entry(op.actor.personId, at, 'withdrawn'));
        await tx.append(event(op, 'allowed', place(x), x.id, { disclosure: x.id, disclosureNumber: x.number, noteChars: note!.length }));
        return { disclosure: disclosureView(next), replayed: false };
      });
    },
    async disclosure(session: string, id: string) {
      const op = await operation(session, 'oversight.disclosure.read');
      const doc = await load('ovDisclosures', id);
      if (!doc) return refuse(op, 'disclosure_not_found', 404);
      if (!reads(op, rec(doc))) return refuse(op, 'permission_denied', 403, place(doc), doc.id);
      const s = (await settingsOf(rec(doc))).settings as OversightPackSettings;
      return { disclosure: disclosureView(doc, true), personId: op.actor.personId, can: { decide: doc.status === 'drafted' && !('refused' in approverOf(op, rec(doc), doc.preparedBy, s.disclosureApproverIndependent)),
        withdraw: doc.status === 'published' && ((doc.preparedBy === op.actor.personId && !!minCan(op, P.exportRequest, rec(doc))) || !!minCan(op, P.exportApprove, rec(doc), { initiatorPersonId: 'oversight:none', amountMinor: 0 })) } };
    },
    // Public: a published disclosure (aggregates only), or the note that it was withdrawn. Nothing else is reachable without a session.
    async publicDisclosure(id: string) {
      const doc = await load('ovDisclosures', id);
      if (!doc || (doc.status !== 'published' && doc.status !== 'withdrawn')) return null;
      if (doc.status === 'withdrawn') return { number: doc.number, district: doc.scopeJurisdiction, month: doc.month, status: 'withdrawn' as const, withdrawnOn: istDay(new Date(doc.withdrawn!.at)) };
      return { number: doc.number, district: doc.scopeJurisdiction, month: doc.month, status: 'published' as const, publishedOn: istDay(new Date(doc.publishedAt!)), sha256: doc.sha256, figures: JSON.parse(doc.content) };
    },

    async startReview(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.access.review');
      const d = await districtOf(op, body, [P.exportRequest, P.exportApprove]);
      if (!minCan(op, P.exportRequest, d) && !minCan(op, P.exportApprove, d, { initiatorPersonId: 'oversight:none', amountMinor: 0 })) return refuse(op, 'permission_denied', 403, ministryPlace(d));
      const s = await gate(op, d), requestKey = keyOf(body);
      if (!requestKey) return refuse(op, 'request_key_required', 400, ministryPlace(d));
      const today = istDay(op.at), windowFrom = addDays(today, -s.usageWindowDays);
      const items = await privilegedItems(d.stateScope, d.jurisdiction, op.at, s, windowFrom);
      return guarded(op, ministryPlace(d), d.stateScope, async tx => {
        const [seen] = await tx.find('ovAccessReviews', { stateScope: d.stateScope, requestKey });
        if (seen) { if (seen.startedBy !== op.actor.personId || seen.scopeJurisdiction !== d.jurisdiction) throw new Refusal('request_key_reused', 409); return { review: seen, replayed: true }; }
        if ((await tx.find('ovAccessReviews', { stateScope: d.stateScope, status: 'open' })).some(x => x.scopeJurisdiction === d.jurisdiction)) throw new Refusal('review_already_open', 409);
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, d.stateScope, d.jurisdiction, 'PRV');
        const x: OvAccessReview = { id: randomUUID(), number, seq, stateScope: d.stateScope, scopeJurisdiction: d.jurisdiction, requestKey, ...(items.length ? { openKey: d.stateScope + ':' + d.jurisdiction } : {}), windowFrom, windowTo: today, dueOn: addDays(today, 14), status: items.length ? 'open' : 'completed',
          startedBy: op.actor.personId, startedRole: role(op), startedAt: at, ...(items.length ? {} : { completedAt: at }), items, version: 1, history: [entry(op.actor.personId, at, 'started', { holders: items.length })], ...synthetic(op) };
        if (await tx.insert('ovAccessReviews', x) === 'duplicate') throw new Refusal('review_already_open', 409);
        await tx.append(event(op, 'allowed', ministryPlace(d), x.id, { review: x.id, reviewNumber: number, district: d.jurisdiction, holders: items.length, findings: items.reduce((n, i) => n + i.findings.length, 0) }));
        return { review: x, replayed: false };
      });
    },
    async decideReviewItem(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.access.decide');
      const doc = await load('ovAccessReviews', body.review);
      if (!doc) return refuse(op, 'review_not_found', 404);
      const r = rec(doc);
      if (!scopeOf(op, [P.exportRequest, P.exportApprove]) || (!minCan(op, P.exportRequest, r) && !minCan(op, P.exportApprove, r, { initiatorPersonId: 'oversight:none', amountMinor: 0 }))) return refuse(op, 'permission_denied', 403, place(doc), doc.id);
      const item = doc.items.find(i => i.ref === body.item);
      if (!item) return refuse(op, 'review_item_not_found', 404, place(doc), doc.id);
      if (item.personId === op.actor.personId) return refuse(op, 'self_review_refused', 403, place(doc), doc.id);
      const outcome = body.outcome === 'retain' || body.outcome === 'removal_recommended' ? body.outcome : null, note = text(body.note, 5, 500);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place(doc), doc.id);
      if (outcome === 'retain' && item.findings.length && note.length < 20) return refuse(op, 'finding_explanation_required', 400, place(doc), doc.id);
      return guarded(op, place(doc), doc.id, async tx => {
        const x = (await tx.get('ovAccessReviews', doc.id))!;
        const cur = x.items.find(i => i.ref === item.ref)!;
        if (cur.decision) { if (cur.decision.by === op.actor.personId && cur.decision.outcome === outcome) return { review: x, replayed: true }; throw new Refusal('review_item_decided', 409); }
        const at = tx.now().toISOString();
        const items = x.items.map(i => i.ref === item.ref ? { ...i, decision: { outcome: outcome!, by: op.actor.personId, role: role(op), at, note: note! } } : i);
        const done = items.every(i => !!i.decision);
        const next = await bump(tx, 'ovAccessReviews', x, { items, ...(done ? { status: 'completed', completedAt: at } : {}) }, entry(op.actor.personId, at, outcome!, { item: item.ref }), done ? ['openKey'] : undefined);
        await tx.append(event(op, 'allowed', place(x), x.id, { review: x.id, reviewNumber: x.number, item: item.ref, outcome: outcome!, findings: item.findings.length, completed: done }));
        return { review: next, replayed: false };
      });
    },

    async overview(session: string) {
      const op = await operation(session, 'oversight.packs.read');
      const scope = scopeOf(op, [...P.ministryRead, P.act, P.close, P.exportRequest, P.exportApprove]);
      if (!scope) return refuse(op, 'permission_denied', 403);
      const inScope = (x: { scopeJurisdiction: string }) => !scope.jurisdiction || x.scopeJurisdiction === scope.jurisdiction;
      const readable = (x: { stateScope: string; scopeJurisdiction: string }) => inScope(x) && reads(op, rec(x));
      const packs = (await store.find('ovPacks', { stateScope: scope.stateScope }, 5000)).filter(readable).sort((a, b) => b.month.localeCompare(a.month) || b.seq - a.seq);
      const disclosures = (await store.find('ovDisclosures', { stateScope: scope.stateScope }, 5000)).filter(readable).sort((a, b) => b.seq - a.seq);
      const reviews = (await store.find('ovAccessReviews', { stateScope: scope.stateScope }, 5000)).filter(readable).sort((a, b) => b.seq - a.seq);
      const district = scope.jurisdiction ?? null, today = istDay(op.at);
      const st = district ? await settingsOf({ stateScope: scope.stateScope, jurisdiction: district }) : null;
      const s = (st?.settings ?? oversightPackFamily.defaults) as OversightPackSettings;
      const lastReview = district ? reviews.find(x => x.status === 'completed') : undefined;
      await store.record(event(op, 'allowed', ministryPlace({ stateScope: scope.stateScope, jurisdiction: district ?? undefined }), scope.stateScope, { packs: packs.length, disclosures: disclosures.length, reviews: reviews.length }));
      return { scope, today, personId: op.actor.personId, packs: packs.map(x => packView(x)), disclosures: disclosures.map(x => disclosureView(x)),
        reviews: reviews.map(x => ({ ...x, items: x.items.map(i => ({ ...i, canDecide: !i.decision && i.personId !== op.actor.personId && x.status === 'open' })) })),
        removalRecommended: reviews.flatMap(x => x.items.filter(i => i.decision?.outcome === 'removal_recommended').map(i => ({ review: x.number, district: x.scopeJurisdiction, personId: i.personId, roles: i.roles, findings: i.findings }))),
        reviewDue: district ? (!lastReview || addDays(istDay(new Date(lastReview.completedAt!)), s.reviewIntervalDays) <= today) : null, settings: s, rules: st ? { sources: st.sources, productionReady: st.productionReady } : null,
        lastEndedMonth: (() => { const d = new Date(op.at); d.setUTCDate(1); d.setUTCDate(0); return d.toISOString().slice(0, 7); })(),
        can: { prepare: !!scope && (!!minCan(op, P.exportRequest, { stateScope: scope.stateScope, jurisdiction: district ?? '' }) || (!district && grantedPermissions(op.actor.assignment!).includes(P.exportRequest))),
          review: grantedPermissions(op.actor.assignment!).some(p => p === P.exportRequest || p === P.exportApprove) } };
    },
  };
}
export type OversightPacks = ReturnType<typeof makeOversightPacks>;
