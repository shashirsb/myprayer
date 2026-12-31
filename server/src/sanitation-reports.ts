// Public cleanliness reports (Phase 10, red team; decisions DD-300..): a devotee reports an unclean public area from a QR-linked page, without signing in, in
// English or Kannada. No name or contact is asked. The devotee gets a private reference and an access code (stored only as a hash) to check the status.
// A report opens ONE inspection for the sanitation supervisors through the existing round workflow (src/sanitation.ts openReportRound); further reports of the
// same area while that inspection is open join it (counted), so repeated reports never create a second inspection or a second corrective action. Abuse controls
// (per-source hourly limit, a duplicate window, failed status checks) use a keyed hash of the address; the page never shows other reports, photos or staff names.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess } from './fund-core.ts';
import type { HospitalityStore, HospitalityTx, SanitationReport } from './hospitality-store.ts';
import { publicAreaCategories, reportCategoryLabels, reportLimits } from './sanitation-policy.ts';
import { entry } from './sanitation-ops-util.ts';
import type { makeSanitation } from './sanitation.ts';
import { policyVersion } from './roles.ts';

type Ctx = ReturnType<typeof makeSanitation>['ctx'];
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const accessAlphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(randomBytes(10), b => accessAlphabet[b % accessAlphabet.length]).join('');
const photoTypes = ['image/jpeg', 'image/png'];

export function makeSanitationReports(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, ctx: Ctx) {
  const core = ctx.core;
  const { activeIn } = core;
  const templeByCode = async (code: unknown) => typeof code === 'string' && /^[A-Za-z0-9-]{2,40}$/.test(code) && options.registry.byCode ? options.registry.byCode(code) : null;
  const sourceKey = (institution: string, address: string) => sha('sanitation-report|' + institution + '|' + (address || 'unknown'));
  const denied = async (institution: string | undefined, jurisdiction: string | undefined, reason: string, status: number, detail: Record<string, string | number | boolean> = {}): Promise<never> => {
    if (institution) await store.record({ actor: 'public:online', actorType: 'service', action: 'sanitation.public_report', outcome: 'denied', reason, institution, jurisdiction, record: undefined,
      correlation: randomUUID(), at: core.clock(), policyVersion, detail });
    throw new AccessError(status, reason);
  };
  const run = async <T>(temple: { id: string; jurisdiction?: string }, body: (tx: HospitalityTx) => Promise<T>) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try { return await store.transact(body); } catch (error) {
        if (error instanceof Retry && attempt < 4) continue;
        if (error instanceof Refusal) return denied(temple.id, temple.jurisdiction, error.reason, error.status);
        if (error instanceof Retry) return denied(temple.id, temple.jurisdiction, 'concurrent_change_retry', 409);
        throw error;
      }
    }
    throw new Retry();
  };

  // The temple's public areas for the page: only areas of public categories, active; never kitchens, waste yards or guest blocks.
  async function areas(code: string) {
    const temple = await templeByCode(code);
    if (!temple) throw new AccessError(404, 'temple_not_found');
    const state = await store.transact(async tx => { try { await activeIn(tx, temple.id, 'sanitation'); return true; } catch { return false; } });
    if (!state) return { temple: { code: temple.registryCode ?? code, name: temple.name }, open: false as const, areas: [], categories: reportCategoryLabels.map(([k]) => k) };
    const list = (await store.find('sanitationAreas', { institution: temple.id, status: 'active' }, 500)).filter(a => publicAreaCategories.includes(a.category));
    return { temple: { code: temple.registryCode ?? code, name: temple.name }, open: true as const, categories: reportCategoryLabels.map(([k]) => k),
      areas: list.sort((a, b) => a.name.localeCompare(b.name)).map(a => ({ id: a.id, name: a.name, category: a.category, location: a.location })) };
  }

  async function submit(code: string, body: Record<string, unknown>, ctxIn: { address: string }) {
    const temple = await templeByCode(code);
    if (!temple) throw new AccessError(404, 'temple_not_found');
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const areaId = typeof body.area === 'string' && uuidPattern.test(body.area) ? body.area : null;
    const category = typeof body.category === 'string' && reportCategoryLabels.some(([k]) => k === body.category) ? body.category : null;
    const language = body.language === 'kn' ? 'kn' as const : 'en' as const;
    const rawDesc = typeof body.description === 'string' ? body.description.replace(/\s+/g, ' ').trim() : '';
    const description = rawDesc.length <= reportLimits.descriptionMax ? rawDesc : null;
    let photo: SanitationReport['photo'];
    if (body.photo !== undefined && body.photo !== null) {
      const p = body.photo as { contentType?: unknown; base64?: unknown };
      if (typeof p?.contentType !== 'string' || !photoTypes.includes(p.contentType) || typeof p.base64 !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(p.base64)) return denied(temple.id, temple.jurisdiction, 'photo_type_not_allowed', 400);
      if (Buffer.from(p.base64, 'base64').length > reportLimits.photoMaxBytes) return denied(temple.id, temple.jurisdiction, 'photo_too_large', 413);
      photo = { contentType: p.contentType, base64: p.base64 };
    }
    const invalid = !requestKey ? 'request_key_required' : !areaId ? 'area_required' : !category ? 'category_required' : description === null ? 'description_too_long' : null;
    if (invalid) return denied(temple.id, temple.jurisdiction, invalid, 400);
    const source = sourceKey(temple.id, ctxIn.address);
    const eff = await ctx.settingsOf(temple);
    if (ctx.production && !eff.productionReady) return denied(temple.id, temple.jurisdiction, 'sanitation_rules_pending', 409);
    const secret = newCode();
    const label = reportCategoryLabels.find(([k]) => k === category)![1];
    const supervisors = (await ctx.people(temple, core.clock())).supervisors;
    return run(temple, async tx => {
      await activeIn(tx, temple.id, 'sanitation');
      const at = tx.now(), iso = at.toISOString();
      const dedupeKey = 'req|' + requestKey;
      const [again] = await tx.find('sanitationReports', { institution: temple.id, dedupeKey });
      if (again) return { received: true as const, replayed: true as const, reference: again.reference, accessCode: null, status: again.status ?? 'received' };
      const area = await tx.get('sanitationAreas', areaId!);
      if (!area || area.institution !== temple.id || area.status !== 'active' || !publicAreaCategories.includes(area.category)) throw new Refusal('area_not_found', 404);
      // One window document per source serialises concurrent reports from the same source (a conflicting write is retried, so the limit cannot be passed by racing).
      const [win] = await tx.find('sanitationReports', { institution: temple.id, dedupeKey: 'win|' + source });
      const recent = (win?.recent ?? []).filter(r => at.getTime() - Date.parse(r.at) < 3_600_000);
      if (recent.length >= reportLimits.perSourcePerHour) throw new Refusal('too_many_reports', 429);
      if (recent.some(r => r.area === area.id && r.category === category && at.getTime() - Date.parse(r.at) < reportLimits.duplicateMinutes * 60_000)) throw new Refusal('duplicate_report', 409);
      const next = [...recent, { at: iso, area: area.id, category: category! }];
      if (win) { if (!await tx.update('sanitationReports', win.id, { version: win.version }, { recent: next, version: win.version + 1 })) throw new Retry(); }
      else if (await tx.insert('sanitationReports', { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind: 'window', reference: 'win', dedupeKey: 'win|' + source,
        sourceKey: source, recent: next, version: 1, createdAt: iso, history: [] }) === 'duplicate') throw new Retry();
      const { seq, number } = await ctx.numberFor(tx, temple.id, 'CLR');
      const report: SanitationReport = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind: 'report', reference: number, dedupeKey, requestKey: requestKey!,
        areaId: area.id, areaCode: area.code, areaName: area.name, category: category!, ...(description ? { description } : {}), language, codeHash: sha(secret), sourceKey: source,
        status: 'received', ...(photo ? { photo } : {}), version: 1, createdAt: iso, history: [entry('public', iso, 'received', { category: category!, area: area.code })], ...(area.synthetic ? { synthetic: true as const } : {}) };
      // An inspection for this area opened by an earlier report and still open: join it (counted) instead of opening another.
      const open = (await tx.find('sanitationRounds', { institution: temple.id, areaId: area.id })).find(r => r.report && r.status !== 'closed' && r.status !== 'cancelled');
      let joined = false, round = open ?? null;
      if (open) {
        joined = true;
        const upd = { report: { ...open.report!, count: open.report!.count + 1 }, version: open.version + 1, history: [...open.history, entry('public', iso, 'public_report_joined', { category: category!, count: open.report!.count + 1 })] };
        if (!await tx.update('sanitationRounds', open.id, { version: open.version }, upd)) throw new Retry();
      } else {
        round = await ctx.openReportRound(tx, { report, area, s: eff.settings, temple, at, supervisors, label, policy: { version: eff.policy.version, source: eff.policy.source } });
      }
      report.status = 'inspection'; if (round) { report.roundId = round.id; report.roundNumber = round.number; } if (joined) report.joined = true;
      if (await tx.insert('sanitationReports', report) === 'duplicate') throw new Retry();
      await tx.append(ctx.systemEvent('sanitation.public_report.received', temple.id, temple.jurisdiction, report.id, at, { report: report.reference, area: area.code, category: category!,
        round: round?.number ?? 'none', joined, withImage: !!photo, withNote: !!description, sourceDigest: source.slice(0, 12) }));
      return { received: true as const, replayed: false as const, reference: report.reference, accessCode: secret, status: report.status, joined };
    });
  }

  async function status(code: string, body: Record<string, unknown>, ctxIn: { address: string }) {
    const temple = await templeByCode(code);
    if (!temple) throw new AccessError(404, 'temple_not_found');
    const reference = typeof body.reference === 'string' ? body.reference.trim().slice(0, 60) : '', given = typeof body.accessCode === 'string' ? body.accessCode.trim().toUpperCase().slice(0, 20) : '';
    const source = sourceKey(temple.id, ctxIn.address);
    return run(temple, async tx => {
      const at = tx.now();
      const [win] = await tx.find('sanitationReports', { institution: temple.id, dedupeKey: 'win|' + source });
      const failed = (win?.failedChecks ?? []).filter(t => at.getTime() - Date.parse(t) < 3_600_000);
      if (failed.length >= reportLimits.failedChecksPerHour) throw new Refusal('status_check_locked', 429);
      const [r] = reference ? await tx.find('sanitationReports', { institution: temple.id, reference }) : [];
      const want = Buffer.from(r?.codeHash ?? '0'.repeat(64)), got = Buffer.from(sha(given));
      if (!r || r.kind !== 'report' || want.length !== got.length || !timingSafeEqual(want, got)) {
        const next = [...failed, at.toISOString()];
        if (win) await tx.update('sanitationReports', win.id, { version: win.version }, { failedChecks: next, version: win.version + 1 });
        else await tx.insert('sanitationReports', { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind: 'window', reference: 'win', dedupeKey: 'win|' + source, sourceKey: source,
          failedChecks: next, recent: [], version: 1, createdAt: at.toISOString(), history: [] });
        // The failed check is committed (not rolled back) by returning a result, then refused outside the transaction.
        return { notFound: true as const };
      }
      const round = r.roundId ? await tx.get('sanitationRounds', r.roundId) : null;
      const state = round ? (round.status === 'closed' ? 'closed' : round.status === 'cancelled' ? 'closed' : 'inspection') : (r.status ?? 'received');
      return { notFound: false as const, reference: r.reference, receivedAt: r.createdAt, area: r.areaName, status: state, ...(state === 'closed' && round ? { closedOn: round.history[round.history.length - 1]?.at ?? null } : {}) };
    }).then(res => { if (res.notFound) throw new AccessError(404, 'not_found'); const { notFound: _n, ...rest } = res; return rest; });
  }

  // Staff side: the reports of this temple for supervisors and readers (counts and rows; never the reporter's source).
  async function list(session: string) {
    const op = await core.operation(session, 'sanitation.public_report.read');
    const { temple, place } = await ctx.myTemple(op);
    if (!ctx.fullReader(op, place)) return core.refuse(op, 'permission_denied', 403, place, temple.id);
    const rows = (await store.find('sanitationReports', { institution: temple.id, kind: 'report' }, 2000)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { temple, reports: rows.map(r => ({ id: r.id, reference: r.reference, area: r.areaName, areaCode: r.areaCode, category: r.category, description: r.description ?? null, language: r.language, status: r.status,
      round: r.roundNumber ?? null, roundId: r.roundId ?? null, joined: !!r.joined, hasPhoto: !!r.photo, receivedAt: r.createdAt })) };
  }
  return { areas, submit, status, list, categories: reportCategoryLabels };
}
