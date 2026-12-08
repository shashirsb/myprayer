// Government oversight (module 18): controlled audit evidence exports (OV-8).
//
//   request ──► an officer holding the request power names the kind, filters and a purpose, within the district they are assigned to (or, at state
//               level, one named district); ──► approved or rejected by a different officer holding the approval power under a current authority
//               instrument whose scope covers that district ──► generated once, at the requester's first download, from records inside the requester's
//               scope at that moment ──► downloaded only by the requester, until the expiry and up to the download limit; every download is evidenced
//               with the checksum ──► revocable by the requester or an approver before expiry.
// Contents carry record numbers, dates and role titles; the people who acted appear as stable pseudonyms within one export unless OV-8 says otherwise.
// Free text of responses and notes is never exported. A cell that could be read as a formula is neutralised. There is no state-wide export: each names
// one district, so the rules (OV-8) that govern it are the district's.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { entry } from './governance.ts';
import { Refusal, addDays, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { OvExport } from './hospitality-store.ts';
import type { OversightContext } from './oversight-flags.ts';
import { exportKindLabels, flagKindLabels, oversightPolicy } from './oversight-policy.ts';
import type { OversightSettings } from './oversight-policy.ts';
import { assignmentWorkspace } from './roles.ts';
import { istDay } from './settlement.ts';

const P = oversightPolicy.permissions;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const csvCell = (value: unknown) => {
  let v = value === undefined || value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
  return /[",\n\r]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
};
const csv = (columns: string[], rows: unknown[][]) => [columns.join(','), ...rows.map(r => r.map(csvCell).join(','))].join('\n') + '\n';

export function makeOversightExports(ctx: OversightContext) {
  const { core, store, options, settingsOf, scopeOf, inScope, minCan, templePlace, ministryPlace, templeOf, notify, numberFor, bump, load, requestKeyOf, synthetic, role, operation, event, refuse, guarded,
    lineageEvents, ministryHolders } = ctx;
  const exportFacts = (x: Pick<OvExport, 'id' | 'number' | 'exportKind' | 'scopeJurisdiction'>) => ({ export: x.id, exportNumber: x.number, exportKind: x.exportKind, district: x.scopeJurisdiction ?? '' });
  const place = (x: { stateScope: string; scopeJurisdiction?: string }) => ministryPlace({ stateScope: x.stateScope, jurisdiction: x.scopeJurisdiction });
  // The export's own scope as a temple-shaped scope (district).
  const rec = (x: { stateScope: string; scopeJurisdiction?: string }) => ({ stateScope: x.stateScope, jurisdiction: x.scopeJurisdiction ?? '' });
  const view = (x: OvExport) => { const { generated, ...rest } = x; return { ...rest, generated: generated ? { at: generated.at, rows: generated.rows, bytes: generated.bytes, sha256: generated.sha256, columns: generated.columns, truncated: generated.truncated } : undefined }; };

  async function filtersOf(op: ReturnType<typeof Object>, body: Record<string, unknown>, district: string, stateScope: string) {
    const f: OvExport['filters'] = {};
    const raw = body.filters && typeof body.filters === 'object' && !Array.isArray(body.filters) ? body.filters as Record<string, unknown> : body;
    if (raw.from !== undefined && raw.from !== '') { if (!validDay(raw.from)) return { error: 'invalid_filter' }; f.from = raw.from; }
    if (raw.to !== undefined && raw.to !== '') { if (!validDay(raw.to)) return { error: 'invalid_filter' }; f.to = raw.to; }
    if (f.from && f.to && f.from > f.to) return { error: 'invalid_filter' };
    if (raw.flagKind !== undefined && raw.flagKind !== '') { if (typeof raw.flagKind !== 'string' || !flagKindLabels.some(([k]) => k === raw.flagKind)) return { error: 'invalid_filter' }; f.flagKind = raw.flagKind; }
    if (raw.status !== undefined && raw.status !== '') { if (!['open', 'responded', 'closed', 'dismissed', 'live'].includes(String(raw.status))) return { error: 'invalid_filter' }; f.status = String(raw.status); }
    if (raw.temple !== undefined && raw.temple !== '') {
      const t = typeof raw.temple === 'string' && /^[a-z0-9-]{3,64}$/.test(raw.temple) ? await templeOf(raw.temple) : null;
      if (!t || t.stateScope !== stateScope || t.jurisdiction !== district) return { error: 'temple_out_of_scope' };
      f.temple = t.id;
    }
    void op;
    return { filters: f };
  }

  // Rows for an export, from records inside the district only; the row limit applies to what is returned.
  async function generate(x: OvExport, s: OversightSettings, at: Date) {
    const f = x.filters, district = x.scopeJurisdiction!;
    const flags = (await store.find('ovFlags', { stateScope: x.stateScope, jurisdiction: district, ...(f.temple ? { institution: f.temple } : {}) }, 5000))
      .filter(r => (!f.flagKind || r.kind === f.flagKind) && (!f.from || r.detectedOn >= f.from) && (!f.to || r.detectedOn <= f.to)
        && (!f.status || (f.status === 'live' ? r.status === 'open' || r.status === 'responded' : r.status === f.status))).sort((a, b) => a.number.localeCompare(b.number));
    const codes = new Map<string, string>();
    for (const id of new Set(flags.map(r => r.institution))) codes.set(id, (await templeOf(id))?.registryCode ?? id);
    const pseudonym = (actor: string) => s.exportShowActors ? actor : 'P-' + sha(actor + '|' + x.number).slice(0, 10);
    let columns: string[], rows: unknown[][];
    if (x.exportKind === 'flags') {
      const steps = await store.find('ovRemediations', { stateScope: x.stateScope, jurisdiction: district }, 5000);
      columns = ['flag_number', 'temple_code', 'district', 'signal', 'severity', 'status', 'level', 'detected_on', 'last_seen', 'occurrences', 'cleared', 'responses', 'steps', 'steps_verified', 'closed_on', 'closure_outcome', 'subject_number'];
      rows = flags.map(r => { const mine = steps.filter(y => y.flagId === r.id);
        return [r.number, codes.get(r.institution), r.jurisdiction, r.kind, r.severity, r.status, r.level, r.detectedOn, istDay(new Date(r.lastSeenAt)), r.occurrences, !!r.clearedAt, r.responses.length, mine.length, mine.filter(y => y.status === 'verified').length,
          r.closure ? istDay(new Date(r.closure.at)) : '', r.closure?.outcome ?? '', r.subject.number ?? '']; });
    } else if (x.exportKind === 'remediations') {
      const ids = new Set(flags.map(r => r.id)), byFlag = new Map(flags.map(r => [r.id, r]));
      columns = ['step_number', 'flag_number', 'temple_code', 'district', 'status', 'due_on', 'set_by_level', 'reports', 'returns', 'verified_on'];
      rows = (await store.find('ovRemediations', { stateScope: x.stateScope, jurisdiction: district }, 5000)).filter(r => ids.has(r.flagId)).sort((a, b) => a.number.localeCompare(b.number))
        .map(r => [r.number, r.flagNumber, codes.get(r.institution), byFlag.get(r.flagId)!.jurisdiction, r.status, r.dueOn, r.createdLevel, r.reports.length, r.returns.length, r.verification ? istDay(new Date(r.verification.at)) : '']);
    } else {
      columns = ['flag_number', 'temple_code', 'seq', 'at', 'action', 'outcome', 'reason', 'role', 'actor', 'record_kind', 'event_hash'];
      rows = [];
      for (const r of flags) {
        const steps = await store.find('ovRemediations', { flagId: r.id }, 200), visits = await store.find('ovVisits', { flagId: r.id }, 200);
        const kindOf = new Map<string, string>([[r.id, 'flag'], ...steps.map(y => [y.id, 'remediation'] as [string, string]), ...visits.map(y => [y.id, 'visit'] as [string, string]), ...(r.subject.id ? [[r.subject.id, 'subject'] as [string, string]] : [])]);
        for (const e of (await lineageEvents(r.institution, new Set(kindOf.keys()))) ?? []) rows.push([r.number, codes.get(r.institution), e.seq, e.at, e.action, e.outcome, e.reason ? redactText(e.reason, 120) : '', e.role ?? '', pseudonym(e.actor), kindOf.get(e.record), e.hash]);
      }
      rows.sort((a, b) => Number(a[2]) - Number(b[2]));
    }
    const truncated = rows.length > s.exportRowLimit;
    rows = rows.slice(0, s.exportRowLimit);
    const content = csv(columns, rows);
    void at;
    return { content, rows: rows.length, columns, truncated };
  }

  return {
    async request(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.export.request');
      const a = op.actor.assignment;
      const scope = scopeOf(op, [P.exportRequest]);
      if (!a || !scope) return refuse(op, 'permission_denied', 403);
      const district = scope.jurisdiction ?? (typeof body.jurisdiction === 'string' && /^[a-z0-9-]{3,64}$/.test(body.jurisdiction) ? body.jurisdiction : null);
      if (scope.jurisdiction && typeof body.jurisdiction === 'string' && body.jurisdiction && body.jurisdiction !== scope.jurisdiction) return refuse(op, 'permission_denied', 403);
      if (!district) return refuse(op, 'jurisdiction_required', 400);
      const target = { stateScope: scope.stateScope, scopeJurisdiction: district };
      if (!minCan(op, P.exportRequest, rec(target))) return refuse(op, 'permission_denied', 403, place(target));
      const s = (await settingsOf(rec(target))).settings;
      if (ctx.production && !(await settingsOf(rec(target))).productionReady) return refuse(op, 'oversight_rules_pending', 409, place(target), scope.stateScope, { missing: (await settingsOf(rec(target))).missing.join(',') });
      const kind = typeof body.kind === 'string' && exportKindLabels.some(([k]) => k === body.kind) ? body.kind as OvExport['exportKind'] : null;
      const purpose = text(body.purpose, 10, 500), requestKey = requestKeyOf(body);
      const filters = await filtersOf(op, body, district, scope.stateScope);
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_kind' : !s.exportKinds.includes(kind) ? 'export_kind_not_allowed' : !purpose ? 'purpose_required' : 'error' in filters ? filters.error : null;
      if (invalid) return refuse(op, invalid, 400, place(target), scope.stateScope, { field: invalid });
      return guarded(op, place(target), scope.stateScope, async tx => {
        const [seen] = await tx.find('ovExports', { stateScope: scope.stateScope, requestKey: requestKey! });
        if (seen) { if (seen.requestedBy !== op.actor.personId || seen.exportKind !== kind || seen.purpose !== purpose) throw new Refusal('request_key_reused', 409); return { export: view(seen), replayed: true }; }
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, scope.stateScope, 'EXP', scope.stateScope);
        const x: OvExport = { id: randomUUID(), number, seq, stateScope: scope.stateScope, scopeJurisdiction: district, requestKey: requestKey!, exportKind: kind!, filters: (filters as { filters: OvExport['filters'] }).filters,
          purpose: purpose!, status: 'requested', requestedBy: op.actor.personId, requestedRole: role(op), requestedAt: at, maxDownloads: s.exportMaxDownloads, downloads: [], version: 1,
          history: [entry(op.actor.personId, at, 'requested')], ...synthetic(op) };
        if (await tx.insert('ovExports', x) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place(target), x.id, { ...exportFacts(x), purposeChars: purpose!.length, filterCount: Object.keys(x.filters).length }));
        const approvers = [...new Set([...await ministryHolders({ stateScope: scope.stateScope, jurisdiction: district }, P.exportApprove, tx.now(), 'any')])].filter(p => p !== op.actor.personId);
        await notify(tx, s, { stateScope: scope.stateScope, institution: scope.stateScope, jurisdiction: district, synthetic: x.synthetic }, 'export_requested', approvers, x.id + ':requested',
          { subject: x, title: `Evidence export ${number} awaits approval`, body: `${exportKindLabels.find(([k]) => k === kind)![1]} for ${district}.` });
        return { export: view(x), replayed: false };
      });
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.export.decide');
      const { doc, ref } = await load('ovExports', body.export);
      if (!doc) return refuse(op, 'export_not_found', 404, undefined, ref);
      const authority = minCan(op, P.exportApprove, rec(doc), { initiatorPersonId: doc.requestedBy, amountMinor: 0 });
      if (!authority) {
        if (doc.requestedBy === op.actor.personId && minCan(op, P.exportApprove, rec(doc), { initiatorPersonId: 'lookup:other', amountMinor: 0 })) return refuse(op, 'approver_not_independent', 403, place(doc), doc.id);
        return refuse(op, 'permission_denied', 403, place(doc), doc.id);
      }
      const s = (await settingsOf(rec(doc))).settings;
      const outcome = body.outcome === 'approved' || body.outcome === 'rejected' ? body.outcome : null, note = text(body.note, 5, 500);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place(doc), doc.id);
      return guarded(op, place(doc), doc.id, async tx => {
        const x = (await tx.get('ovExports', doc.id))!;
        if (x.status !== 'requested') {
          if (x.decision?.by === op.actor.personId && x.decision.outcome === outcome) return { export: view(x), replayed: true };
          throw new Refusal('export_already_decided', 409, { status: x.status });
        }
        const at = tx.now(), iso = at.toISOString();
        const next = await bump(tx, 'ovExports', x, { status: outcome === 'approved' ? 'approved' : 'rejected', decision: { by: op.actor.personId, role: role(op), at: iso, outcome: outcome!, note: note!, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) },
          ...(outcome === 'approved' ? { expiresAt: new Date(at.getTime() + s.exportExpiryHours * 3_600_000).toISOString(), maxDownloads: s.exportMaxDownloads } : {}) }, entry(op.actor.personId, iso, outcome!));
        await tx.append(event(op, 'allowed', place(x), x.id, { ...exportFacts(x), outcome: outcome!, requestedBy: x.requestedBy, noteChars: note!.length, ...(authority.authorityReference ? { authorityReference: redactText(authority.authorityReference) } : {}) }, 'oversight.export.' + (outcome === 'approved' ? 'approve' : 'reject')));
        await notify(tx, s, { stateScope: x.stateScope, institution: x.stateScope, jurisdiction: x.scopeJurisdiction, synthetic: x.synthetic }, 'export_decided', [x.requestedBy], x.id + ':decided',
          { subject: x, title: `Evidence export ${x.number} ${outcome}`, body: outcome === 'approved' ? `Download before ${next.expiresAt}.` : 'Not approved.' });
        return { export: view(next), replayed: false };
      });
    },
    // The requester downloads: generated on the first download from the requester's current scope, then the same content (and checksum) each time.
    async download(session: string, id: string) {
      const op = await operation(session, 'oversight.export.download');
      const { doc, ref } = await load('ovExports', id);
      if (!doc) return refuse(op, 'export_not_found', 404, undefined, ref);
      if (doc.requestedBy !== op.actor.personId) return refuse(op, 'export_not_yours', 403, place(doc), doc.id);
      if (!minCan(op, P.exportRequest, rec(doc)) || !inScope(scopeOf(op, [P.exportRequest]), rec(doc))) return refuse(op, 'permission_denied', 403, place(doc), doc.id);
      const s = (await ctx.gate(op, { id: doc.stateScope, ...rec(doc) }, place(doc))).settings;
      const result = await guarded(op, place(doc), doc.id, async tx => {
        const x = (await tx.get('ovExports', doc.id))!;
        if (x.status !== 'approved' && x.status !== 'generated') throw new Refusal(x.status === 'revoked' ? 'export_revoked' : 'export_not_approved', 409, { status: x.status });
        const at = tx.now();
        if (!x.expiresAt || at.toISOString() >= x.expiresAt) throw new Refusal('export_expired', 409);
        if (x.downloads.length >= x.maxDownloads) throw new Refusal('download_limit_reached', 409);
        let current = x;
        if (!x.generated) {
          const g = await generate(x, s, at);
          current = await bump(tx, 'ovExports', x, { status: 'generated', generated: { at: at.toISOString(), rows: g.rows, bytes: Buffer.byteLength(g.content), sha256: sha(g.content), columns: g.columns, truncated: g.truncated, content: g.content } }, entry(op.actor.personId, at.toISOString(), 'generated', { rows: g.rows }));
        }
        const gen = current.generated!;
        const downloads = [...current.downloads, { at: at.toISOString(), by: op.actor.personId, sha256: gen.sha256, rows: gen.rows }];
        current = await bump(tx, 'ovExports', current, { downloads }, entry(op.actor.personId, at.toISOString(), 'downloaded', { n: downloads.length }));
        await tx.append(event(op, 'allowed', place(x), x.id, { ...exportFacts(x), sha256: gen.sha256, rows: gen.rows, bytes: gen.bytes, truncated: gen.truncated, download: downloads.length, of: x.maxDownloads }, 'oversight.export.download'));
        return { export: view(current), content: gen.content, filename: `${current.number.replaceAll('/', '-')}.csv`, sha256: gen.sha256 };
      });
      return result;
    },
    async revoke(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.export.revoke');
      const { doc, ref } = await load('ovExports', body.export);
      if (!doc) return refuse(op, 'export_not_found', 404, undefined, ref);
      const mine = doc.requestedBy === op.actor.personId && !!minCan(op, P.exportRequest, rec(doc));
      const approver = !mine && !!minCan(op, P.exportApprove, rec(doc), { initiatorPersonId: doc.requestedBy, amountMinor: 0 });
      if (!mine && !approver) return refuse(op, 'permission_denied', 403, place(doc), doc.id);
      const note = text(body.note, 5, 300);
      if (!note) return refuse(op, 'note_required', 400, place(doc), doc.id);
      return guarded(op, place(doc), doc.id, async tx => {
        const x = (await tx.get('ovExports', doc.id))!;
        if (x.status === 'revoked') return { export: view(x), replayed: true };
        if (x.status === 'rejected') throw new Refusal('export_not_approved', 409, { status: x.status });
        const at = tx.now().toISOString();
        const next = await bump(tx, 'ovExports', x, { status: 'revoked', revoked: { by: op.actor.personId, at, note: note! } }, entry(op.actor.personId, at, 'revoked'));
        await tx.append(event(op, 'allowed', place(x), x.id, { ...exportFacts(x), noteChars: note!.length, downloads: x.downloads.length }, 'oversight.export.revoke'));
        return { export: view(next), replayed: false };
      });
    },
    // The requester's own exports, and the requests awaiting an approver whose scope covers them.
    async list(session: string) {
      const op = await operation(session, 'oversight.exports.read');
      const a = op.actor.assignment;
      const scope = a && assignmentWorkspace(a.role) === 'ministry' ? scopeOf(op, [P.exportRequest, P.exportApprove]) : null;
      if (!scope) return refuse(op, 'permission_denied', 403);
      const all = (await store.find('ovExports', { stateScope: scope.stateScope }, 2000)).filter(x => !scope.jurisdiction || x.scopeJurisdiction === scope.jurisdiction);
      const mine = all.filter(x => x.requestedBy === op.actor.personId);
      const approvable = all.filter(x => x.requestedBy !== op.actor.personId && !!minCan(op, P.exportApprove, rec(x), { initiatorPersonId: x.requestedBy, amountMinor: 0 }));
      const can = { request: !!minCan(op, P.exportRequest, { stateScope: scope.stateScope, jurisdiction: scope.jurisdiction ?? '' }), approve: approvable.length > 0 || !!minCan(op, P.exportApprove, { stateScope: scope.stateScope, jurisdiction: scope.jurisdiction ?? '' }, { initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 }) };
      return { personId: op.actor.personId, scope, mine: mine.sort((x, y) => y.seq - x.seq).map(view), awaiting: approvable.filter(x => x.status === 'requested').sort((x, y) => x.seq - y.seq).map(view),
        decided: approvable.filter(x => x.status !== 'requested').sort((x, y) => y.seq - x.seq).slice(0, 50).map(view), can, kinds: exportKindLabels };
    },
    async detail(session: string, id: string) {
      const op = await operation(session, 'oversight.export.read');
      const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('ovExports', id) : null;
      if (!doc) return refuse(op, 'export_not_found', 404);
      const mine = doc.requestedBy === op.actor.personId && !!minCan(op, P.exportRequest, rec(doc));
      const approver = !mine && !!minCan(op, P.exportApprove, rec(doc), { initiatorPersonId: doc.requestedBy, amountMinor: 0 });
      if (!mine && !approver) return refuse(op, 'permission_denied', 403, place(doc), doc.id);
      return { export: view(doc), viewer: mine ? 'requester' : 'approver', personId: op.actor.personId, can: { decide: approver && doc.status === 'requested', download: mine && (doc.status === 'approved' || doc.status === 'generated'), revoke: (mine || approver) && ['approved', 'generated', 'requested'].includes(doc.status) },
        today: istDay(op.at), horizon: addDays(istDay(op.at), 0) };
    },
  };
}
export type OversightExports = ReturnType<typeof makeOversightExports>;
