// Jewellery & Heritage records (Module 15, pre-GCP batch 7):
//   M15-01  appraisal documents attached to an item (image, metadata stripped, audited reads), required before a valuation above the JH-11 threshold;
//           staged inventory import: a custodian uploads a CSV, every row is validated, a different custodian or valuer reviews the batch, and the
//           stager applies it through the ordinary intake (one idempotent intake per row, keyed by batch and line, with its own evidence).
//   M15-02  write-offs and settled insurance claims post once to a heritage journal (demo account codes, idempotent by source key); simulated
//           external notices to the police, the insurer and the Ministry with de-duplication, bounded retries and a visible failure state.
//   M15-03  sealed archive bundles of closed heritage and maintenance records (per-record SHA-256, hash chain, root), verification, and restore
//           of records missing from the live store after the bundle verifies.
// Every rule is JH-11 … JH-13 (src/heritage-policy.ts): proposed values until the department decides; production refuses until they are approved.
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import { redactText } from './evidence.ts';
import { FundRefusal, text, uuidPattern } from './fund-core.ts';
import type { Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import type { HeritageIncident, Valuable } from './funds-store.ts';
import { addDays, validDay } from './hospitality-core.ts';
import type { HeritageAppraisal, HeritageArchive, HeritageEvidenceFile, HeritageImport, HeritageImportRow, HeritageNotice, HospitalityJournalEntry, HospitalityTx, Kind } from './hospitality-store.ts';
import { P, milligrams, systemActor } from './heritage.ts';
import type { Heritage, HeritageContext } from './heritage.ts';
import { conditionLabels, materialLabels } from './heritage-policy.ts';
import type { ObjectStore } from './object-store.ts';
import { ObjectStoreError } from './object-store.ts';
import { processReceiptImage } from './receipt-image-process.ts';
import { istDay } from './settlement.ts';

// Simulated external notice channel (police station, insurer, Ministry). Production has none: notices are held, never sent.
export type HeritageNoticeChannel = { simulated: true; send(n: { recipient: string; incidentNumber: string; registerNumber: string; trigger: string }): Promise<{ ref: string }> };
export function heritageNoticeSimulator() {
  const script: ('fail' | 'ok')[] = [];
  const sent: { recipient: string; incidentNumber: string; trigger: string; ref: string }[] = [];
  let seq = 0;
  return {
    simulated: true as const, sent,
    script(...steps: ('fail' | 'ok')[]) { script.push(...steps); },
    async send(n: { recipient: string; incidentNumber: string; registerNumber: string; trigger: string }) {
      if (script.shift() === 'fail') throw new Error('simulated_channel_failure');
      const ref = `SIM-${n.recipient.toUpperCase()}-${String(++seq).padStart(5, '0')}`;
      sent.push({ recipient: n.recipient, incidentNumber: n.incidentNumber, trigger: n.trigger, ref });
      return { ref };
    },
  };
}

export const heritageMapVersion = 'heritage-demo-map-v1';
// Demo chart (FX-1 still decides the real one): write-off expense against the valuables at valuation; claim receivable against recoveries.
export const heritageAccounts = {
  writeOff: { debit: ['5910-DEMO', 'Heritage valuables written off (demo)'], credit: ['1510-DEMO', 'Heritage valuables at valuation (demo)'] },
  claim: { debit: ['1180-DEMO', 'Insurance claim receivable (demo)'], credit: ['4910-DEMO', 'Insurance recoveries on heritage items (demo)'] },
} as const;
const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
const keyPattern = /^[A-Za-z0-9_-]{8,80}$/;
const referencePattern = /^[A-Za-z0-9][A-Za-z0-9/._: -]{2,63}$/;
const sha = (v: unknown) => createHash('sha256').update(typeof v === 'string' ? v : canonical(v)).digest('hex');
// Canonical JSON (sorted keys) so a record hashes the same whichever store returned it.
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter(k => k !== '_id' && (v as Record<string, unknown>)[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canonical((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v);
}
export const importColumns = ['kind', 'material', 'description', 'quantity', 'weight', 'reference', 'evidenceRef', 'condition', 'purity', 'deity'] as const;
// One CSV line: commas separate, double quotes may wrap a field ("" is a quote).
function csvLine(line: string) {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c; }
    else if (c === '"') quoted = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map(x => x.trim());
}
// Archived kinds: closed heritage records (fund store) and closed maintenance records with their evidence metadata (hospitality store).
const fundKinds = ['heritageIncidents', 'heritageDiscrepancies', 'heritageInspections', 'heritageIssues'] as const;
const hospKinds = ['workOrders', 'assetEvidence'] as const;
type ArchKind = typeof fundKinds[number] | typeof hospKinds[number];
const closedStates: Record<ArchKind, string[]> = { heritageIncidents: ['closed', 'written_off'], heritageDiscrepancies: ['closed'], heritageInspections: ['countersigned'],
  heritageIssues: ['returned', 'cancelled', 'rejected'], workOrders: ['closed'], assetEvidence: ['linked', 'purged'] };
const numberOf = (r: Record<string, unknown>) => String(r.number ?? r.registerNumber ?? r.id);
const at = (v: unknown) => (v as { at?: string } | undefined)?.at;
const dayOf = (r: Record<string, unknown>) => String(r.closedAt ?? at(r.signOff) ?? (r.closure as { at?: string } | undefined)?.at ?? (r.countersign as { at?: string } | undefined)?.at ?? (r.receipt as { at?: string } | undefined)?.at ?? r.purgedAt ?? r.uploadedAt ?? r.updatedAt ?? r.createdAt ?? r.raisedAt ?? r.requestedAt ?? '').slice(0, 10);

export function makeHeritageRecords(heritage: Heritage, ctx: HeritageContext, options: { images?: ObjectStore; channel?: HeritageNoticeChannel }) {
  const { store, hosp, operation, event, refuse, can, require, gate, settingsOf, templeOf, synthetic, reader, readAs, valueOf, systemEvent } = ctx;
  const production = ctx.production;
  const channel = production ? undefined : options.channel;
  const templeFor = async (op: Operation) => {
    const id = op.actor.assignment?.institution;
    const temple = id ? await templeOf(id).catch(() => null) : null;
    if (!temple) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
    return temple;
  };
  const number = async (tx: HospitalityTx, institution: string, series: 'JAP' | 'JIM' | 'JAR') => {
    const temple = await templeOf(institution);
    const year = istDay(tx.now()).slice(0, 4);
    return `${temple.registryCode ?? institution}/${series}-${year}/${String(await tx.nextNumber(institution, series + '-' + year)).padStart(6, '0')}`;
  };
  const write = async <T>(fn: (tx: HospitalityTx) => Promise<T>) => {
    try { return await hosp.transact(fn); } catch (error) { if (error instanceof FundRefusal) throw new AccessError(error.status, error.reason); throw error; }
  };

  // ---- M15-01 appraisal documents. ----
  async function attachAppraisal(session: string, q: URLSearchParams, declaredType: string, data: Buffer) {
    const op = await operation(session, 'heritage.appraisal.attach');
    const v = await ctx.loadValuable(op, q.get('valuable'), [P.value]);
    const place = placeOf(v);
    await gate(op, v.institution, v.id);
    if (v.custodian === op.actor.personId || v.recordedBy === op.actor.personId) return refuse(op, 'self_valuation_refused', 403, place, v.id, ctx.facts(v));
    const requestKey = keyPattern.test(q.get('requestKey') ?? '') ? q.get('requestKey')! : null;
    const appraiser = text(q.get('appraiser'), 3, 80), reference = referencePattern.test((q.get('reference') ?? '').trim()) ? q.get('reference')!.trim() : null;
    const appraisedOn = validDay(q.get('appraisedOn') ?? '') ? q.get('appraisedOn')! : null, valueMinor = toPaise(q.get('value') ?? '');
    if (!requestKey || !appraiser || !reference || !appraisedOn || appraisedOn > istDay(op.at) || !valueMinor || valueMinor <= 0) return refuse(op, 'invalid_appraisal', 400, place, v.id, ctx.facts(v));
    const again = (await hosp.find('heritageAppraisals', { institution: v.institution, requestKey }, 1))[0];
    if (again) return { appraisal: meta(again), replayed: true };
    if (!options.images) return refuse(op, 'image_storage_unavailable', 503, place, v.id);
    const processed = processReceiptImage(data, declaredType);
    if ('refused' in processed) {
      const status = processed.refused === 'image_too_large' ? 413 : ['unsupported_image_type', 'unsupported_image_encoding'].includes(processed.refused) ? 415 : 400;
      return refuse(op, processed.refused, status, place, v.id, { size: data.length, declaredType: declaredType.slice(0, 40) });
    }
    const key = `receipt-images/v1/${randomUUID()}.jpg`;
    try { await options.images.put(key, processed.bytes, processed.contentType); }
    catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, place, v.id); throw error; }
    try {
      return await write(async tx => {
        const a: HeritageAppraisal = { id: randomUUID(), institution: v.institution, jurisdiction: v.jurisdiction, number: await number(tx, v.institution, 'JAP'), requestKey, valuableId: v.id,
          registerNumber: v.registerNumber ?? v.id, appraiser: appraiser!, reference: reference!, appraisedOn: appraisedOn!, valueMinor: valueMinor!, key, sha256: processed.sha256, width: processed.width,
          height: processed.height, size: processed.bytes.length, contentType: 'image/jpeg', uploadedBy: op.actor.personId, uploadedAt: op.at.toISOString(), status: 'attached', ...synthetic(op) };
        if (await tx.insert('heritageAppraisals', a) === 'duplicate') throw new FundRefusal('appraisal_conflict', 409);
        await tx.append(event(op, 'allowed', place, a.id, { ...ctx.facts(v), appraisalNumber: a.number, valuable: v.id, appraisedOn: a.appraisedOn, valueMinor: a.valueMinor,
          appraiserReference: redactText(reference!), imageDigest: 'sha-' + processed.sha256.slice(0, 16), storedBytes: a.size, metadataRemoved: true }));
        return { appraisal: meta(a), replayed: false };
      });
    } catch (error) { await options.images.delete(key).catch(() => undefined); throw error; }
  }
  const meta = (a: HeritageAppraisal) => { const { key: _k, ...rest } = a; void _k; return rest; };
  async function readAppraisal(session: string, id: string) {
    const op = await operation(session, 'heritage.appraisal.read');
    const a = uuidPattern.test(id) ? await hosp.get('heritageAppraisals', id) : null;
    const place = a ? placeOf(a) : undefined;
    // Temple register readers of that temple only; never the Ministry (which sees no images).
    if (!a || !reader(op, place!)) return refuse(op, 'permission_denied', 403, place, a?.id ?? id.slice(0, 64));
    if (!options.images) return refuse(op, 'image_storage_unavailable', 503, place, a.id);
    const object = await options.images.get(a.key).catch(() => null);
    if (!object) return refuse(op, 'image_unavailable', 404, place, a.id);
    await hosp.record(event(op, 'allowed', place, a.id, { appraisalNumber: a.number, valuable: a.valuableId, registerNumber: a.registerNumber }));
    return { body: object.body, contentType: 'image/jpeg' };
  }
  // The appraisal a valuation above the JH-11 threshold must rest on: attached, for this item, no older than the rule allows.
  async function currentAppraisal(valuableId: string, at: Date, maxAgeDays: number) {
    const since = addDays(istDay(at), -maxAgeDays);
    return (await hosp.find('heritageAppraisals', { valuableId, status: 'attached' }, 200)).filter(a => a.appraisedOn >= since).sort((x, y) => y.appraisedOn.localeCompare(x.appraisedOn))[0] ?? null;
  }

  // ---- Photos and documents of an ornament (intake form and item drawer). ----
  // A file chosen in the intake form is uploaded first and held unlinked for its uploader; the intake names it and links it. A file added
  // from the item drawer links at once. Photos are validated and re-encoded (camera details removed); a PDF is checked and kept as sent.
  const fileLimits = { maxBytes: 5 * 1024 * 1024, perIntake: 4, perItem: 20 };
  const fileMeta = (f: HeritageEvidenceFile) => { const { key: _k, ...rest } = f; void _k; return rest; };
  const fileName = (v: string | null, type: string) => {
    const base = (v ?? '').replace(/[^A-Za-z0-9 ._()-]/g, '').trim().slice(0, 80);
    return base || (type === 'application/pdf' ? 'document.pdf' : 'photo.jpg');
  };
  async function uploadEvidence(session: string, q: URLSearchParams, declaredType: string, data: Buffer) {
    const op = await operation(session, 'heritage.evidence.upload');
    const valuableId = q.get('valuable');
    let place: Place, target: Valuable | null = null;
    if (valuableId) {
      target = await ctx.loadValuable(op, valuableId, [P.custody, P.value]);
      place = placeOf(target);
      await gate(op, target.institution, target.id);
      if (['written_off', 'disposed'].includes(target.status)) return refuse(op, 'item_closed', 409, place, target.id, ctx.facts(target));
      const count = (await hosp.find('heritageEvidence', { valuableId: target.id, status: 'linked' }, 200)).length;
      if (count >= fileLimits.perItem) return refuse(op, 'too_many_files', 409, place, target.id, { ...ctx.facts(target), attached: count });
    } else {
      const temple = await templeFor(op);
      place = placeOf({ institution: temple.id, jurisdiction: temple.jurisdiction });
      await require(op, [P.custody], place, temple.id);
      await gate(op, temple.id);
    }
    const record = target?.id ?? place.id;
    const declared = declaredType.split(';')[0].trim().toLowerCase();
    // Phase 9 (DD-147): a photography-restricted item accepts documents (PDF) but no photograph.
    if (target?.heritage?.photographyRestricted && declared !== 'application/pdf') return refuse(op, 'photography_restricted', 403, place, record, ctx.facts(target));
    let stored: { bytes: Buffer; contentType: 'image/jpeg' | 'application/pdf'; sha256: string; width?: number; height?: number };
    if (declared === 'application/pdf') {
      if (!data.length) return refuse(op, 'file_missing', 400, place, record);
      if (data.length > fileLimits.maxBytes) return refuse(op, 'file_too_large', 413, place, record, { size: data.length });
      if (data.subarray(0, 5).toString('latin1') !== '%PDF-') return refuse(op, 'file_type_mismatch', 415, place, record, { size: data.length });
      stored = { bytes: data, contentType: 'application/pdf', sha256: createHash('sha256').update(data).digest('hex') };
    } else {
      const processed = processReceiptImage(data, declaredType);
      if ('refused' in processed) {
        const status = processed.refused === 'image_too_large' ? 413 : ['unsupported_image_type', 'unsupported_image_encoding'].includes(processed.refused) ? 415 : 400;
        return refuse(op, processed.refused, status, place, record, { size: data.length, declaredType: declaredType.slice(0, 40) });
      }
      stored = { bytes: processed.bytes, contentType: 'image/jpeg', sha256: processed.sha256, width: processed.width, height: processed.height };
    }
    if (!options.images) return refuse(op, 'image_storage_unavailable', 503, place, record);
    // The same file sent again by the same person (a retry) returns the copy already held.
    const mine = target ? await hosp.find('heritageEvidence', { valuableId: target.id, status: 'linked' }, 200)
      : (await hosp.find('heritageEvidence', { institution: place.id, uploadedBy: op.actor.personId, status: 'unlinked' }, 200));
    const again = mine.find(f => f.sha256 === stored.sha256 && f.uploadedBy === op.actor.personId);
    if (again) return { file: fileMeta(again), replayed: true };
    const key = `heritage-evidence/v1/${randomUUID()}.${stored.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`;
    try { await options.images.put(key, stored.bytes, stored.contentType); }
    catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, place, record); throw error; }
    const now = op.at.toISOString();
    const f: HeritageEvidenceFile = { id: randomUUID(), institution: place.id, jurisdiction: place.jurisdiction, name: fileName(q.get('name'), stored.contentType), key, sha256: stored.sha256,
      size: stored.bytes.length, contentType: stored.contentType, ...(stored.width ? { width: stored.width, height: stored.height } : {}), uploadedBy: op.actor.personId, uploadedAt: now,
      ...(target ? { valuableId: target.id, registerNumber: target.registerNumber ?? target.id, status: 'linked' as const, linkedAt: now } : { status: 'unlinked' as const }), ...synthetic(op) };
    try {
      await write(async tx => {
        if (await tx.insert('heritageEvidence', f) === 'duplicate') throw new FundRefusal('evidence_conflict', 409);
        await tx.append(event(op, 'allowed', place, target?.id ?? f.id, { ...(target ? ctx.facts(target) : {}), evidenceFile: f.id, contentType: f.contentType, storedBytes: f.size,
          fileDigest: 'sha-' + f.sha256.slice(0, 16), ...(f.contentType === 'image/jpeg' ? { metadataRemoved: true } : {}) }));
      });
    } catch (error) { await options.images.delete(key).catch(() => undefined); throw error; }
    return { file: fileMeta(f), replayed: false };
  }
  async function readEvidence(session: string, id: string) {
    const op = await operation(session, 'heritage.evidence.read');
    const f = uuidPattern.test(id) ? await hosp.get('heritageEvidence', id) : null;
    const place = f ? placeOf(f) : undefined;
    // Temple register readers of that temple; the uploader while the file is not yet linked. Never the Ministry.
    const allowed = !!f && (reader(op, place!) || (f.status === 'unlinked' && f.uploadedBy === op.actor.personId && op.actor.assignment?.institution === f.institution));
    if (!allowed) return refuse(op, 'permission_denied', 403, place, f?.id ?? id.slice(0, 64));
    if (!options.images) return refuse(op, 'image_storage_unavailable', 503, place, f!.id);
    const object = await options.images.get(f!.key).catch(() => null);
    if (!object) return refuse(op, 'image_unavailable', 404, place, f!.id);
    await hosp.record(event(op, 'allowed', place, f!.valuableId ?? f!.id, { evidenceFile: f!.id, ...(f!.registerNumber ? { registerNumber: f!.registerNumber } : {}) }));
    return { body: object.body, contentType: f!.contentType, name: f!.name };
  }
  // Intake (src/heritage.ts): the files named must be this person's own unlinked uploads at this temple. Null when one is not.
  async function intakeFiles(op: Operation, institution: string, ids: string[]) {
    if (ids.length > fileLimits.perIntake) return null;
    const files = await Promise.all(ids.map(id => hosp.get('heritageEvidence', id)));
    return files.every(f => f && f.institution === institution && f.uploadedBy === op.actor.personId && f.status === 'unlinked') ? files as HeritageEvidenceFile[] : null;
  }
  async function linkIntakeFiles(ids: string[], v: Valuable) {
    if (!ids.length) return;
    const at = new Date().toISOString();
    await write(tx => tx.updateMany('heritageEvidence', ids, { status: 'unlinked' }, { status: 'linked', valuableId: v.id, registerNumber: v.registerNumber ?? v.id, linkedAt: at }));
  }
  async function filesOf(valuableId: string) {
    return (await hosp.find('heritageEvidence', { valuableId, status: 'linked' }, 200)).sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt)).map(fileMeta);
  }

  // ---- M15-01 staged inventory import. ----
  async function stageImport(session: string, q: URLSearchParams, declaredType: string, data: Buffer) {
    const op = await operation(session, 'heritage.import.stage');
    const temple = await templeFor(op);
    const place = placeOf({ institution: temple.id, jurisdiction: temple.jurisdiction });
    await require(op, [P.custody], place, temple.id);
    const { s } = await gate(op, temple.id);
    const requestKey = keyPattern.test(q.get('requestKey') ?? '') ? q.get('requestKey')! : null;
    const reference = referencePattern.test((q.get('reference') ?? '').trim()) ? q.get('reference')!.trim() : null;
    if (!requestKey || !reference) return refuse(op, 'invalid_import', 400, place, temple.id);
    if (!['text/csv', 'text/plain'].includes(declaredType)) return refuse(op, 'unsupported_import_type', 415, place, temple.id, { declaredType: declaredType.slice(0, 40) });
    const again = (await hosp.find('heritageImports', { institution: temple.id, requestKey }, 1))[0];
    if (again) return { batch: again, replayed: true };
    const lines = data.toString('utf8').replace(/^﻿/, '').split(/\r?\n/).map((l, i) => ({ l, i: i + 1 })).filter(x => x.l.trim());
    const header = lines.shift();
    const cols = header ? csvLine(header.l) : [];
    if (!cols.length || !['kind', 'material', 'description'].every(c => cols.includes(c)) || cols.some(c => !(importColumns as readonly string[]).includes(c))) return refuse(op, 'invalid_import_header', 400, place, temple.id, { columns: cols.length });
    if (!lines.length || lines.length > s.settings.importMaxRows) return refuse(op, 'import_row_limit', 413, place, temple.id, { rows: lines.length, maxRows: s.settings.importMaxRows });
    const rows: HeritageImportRow[] = lines.map(({ l, i }) => {
      const values = csvLine(l);
      const f: Record<string, string> = {};
      cols.forEach((c, k) => { if (values[k]) f[c] = values[k].slice(0, 200); });
      const errors: string[] = [];
      if (values.length !== cols.length) errors.push('column_count');
      if (!s.settings.intakeKinds.includes(f.kind ?? '')) errors.push('kind');
      if (!materialLabels.some(([k]) => k === f.material)) errors.push('material');
      if (!text(f.description, 5, 200)) errors.push('description');
      if (f.quantity && !/^\d{1,3}$/.test(f.quantity)) errors.push('quantity');
      if (f.weight ? milligrams(f.weight) === null : s.settings.weightRequired) errors.push('weight');
      if (f.reference ? !referencePattern.test(f.reference) : true) errors.push('reference');
      if (f.evidenceRef ? !referencePattern.test(f.evidenceRef) : s.settings.evidenceRefRequired) errors.push('evidenceRef');
      if (f.condition && !conditionLabels.some(([k]) => k === f.condition)) errors.push('condition');
      if (/\b\d{4}\s?\d{4}\s?\d{4}\b/.test(Object.values(f).join(' '))) errors.push('identity_number');
      return { line: i, fields: f, errors };
    });
    const dup = new Map<string, number>();
    for (const r of rows) { const k = (r.fields.reference ?? '') + '|' + (r.fields.description ?? ''); if (dup.has(k)) r.errors.push('duplicate_of_line_' + dup.get(k)); else dup.set(k, r.line); }
    return write(async tx => {
      const b: HeritageImport = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await number(tx, temple.id, 'JIM'), requestKey, reference: reference!, status: 'staged', rows,
        validRows: rows.filter(r => !r.errors.length).length, invalidRows: rows.filter(r => r.errors.length).length, stagedBy: op.actor.personId, stagedAt: op.at.toISOString(), digest: sha(data.toString('utf8')), ...synthetic(op) };
      if (await tx.insert('heritageImports', b) === 'duplicate') throw new FundRefusal('import_conflict', 409);
      await tx.append(event(op, 'allowed', place, b.id, { importNumber: b.number, reference: redactText(reference!), rows: rows.length, validRows: b.validRows, invalidRows: b.invalidRows, fileDigest: 'sha-' + b.digest.slice(0, 16) }));
      return { batch: b, replayed: false };
    });
  }
  async function loadImport(op: Operation, id: unknown, perms: readonly string[]) {
    const b = typeof id === 'string' && uuidPattern.test(id) ? await hosp.get('heritageImports', id) : null;
    await require(op, [...perms], b ? placeOf(b) : null, b?.id);
    return b!;
  }
  async function reviewImport(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'heritage.import.review');
    const b = await loadImport(op, body.batch, [P.custody, P.value]);
    const place = placeOf(b);
    const { s } = await gate(op, b.institution, b.id);
    if (s.settings.importReviewIndependent && b.stagedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, b.id, { importNumber: b.number });
    const decision = body.decision === 'approve' ? 'approve' as const : body.decision === 'reject' ? 'reject' as const : null;
    const reason = text(body.reason, 5, 300);
    if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, b.id);
    if (b.status !== 'staged') return refuse(op, 'invalid_import_state', 409, place, b.id, { status: b.status });
    if (decision === 'approve' && !b.validRows) return refuse(op, 'import_has_no_valid_rows', 409, place, b.id);
    return write(async tx => {
      const review = { by: op.actor.personId, at: op.at.toISOString(), decision, reason: reason! };
      if (!await tx.update('heritageImports', b.id, { status: 'staged' }, { status: decision === 'approve' ? 'approved' : 'rejected', review })) throw new FundRefusal('invalid_import_state', 409);
      await tx.append(event(op, 'allowed', place, b.id, { importNumber: b.number, decision, stagedBy: b.stagedBy, validRows: b.validRows, invalidRows: b.invalidRows, reason: redactText(reason!, 300) }));
      return { batch: { ...b, status: decision === 'approve' ? 'approved' as const : 'rejected' as const, review } };
    });
  }
  // The stager applies an approved batch: every valid row goes through the ordinary intake with a key derived from the batch and line, so a
  // retried or interrupted apply never takes a row in twice.
  async function applyImport(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'heritage.import.apply');
    const b = await loadImport(op, body.batch, [P.custody]);
    const place = placeOf(b);
    await gate(op, b.institution, b.id);
    if (b.stagedBy !== op.actor.personId) return refuse(op, 'not_import_stager', 403, place, b.id, { importNumber: b.number });
    if (b.status !== 'approved' && b.status !== 'applied') return refuse(op, 'invalid_import_state', 409, place, b.id, { status: b.status });
    const rows: HeritageImportRow[] = [];
    for (const r of b.rows) {
      if (r.errors.length) { rows.push(r); continue; }
      try {
        const res = await heritage.intake(session, { ...r.fields, source: 'inventory', requestKey: `imp-${b.id.replace(/-/g, '')}-${r.line}` });
        rows.push({ ...r, valuableId: res.valuable.id, registerNumber: res.valuable.registerNumber, outcome: res.replayed ? 'replayed' : 'intaken' });
      } catch (error) {
        if (!(error instanceof AccessError)) throw error;
        rows.push({ ...r, outcome: 'refused', refusal: error.message });
      }
    }
    const tally = { intaken: rows.filter(r => r.outcome === 'intaken').length, replayed: rows.filter(r => r.outcome === 'replayed').length, refused: rows.filter(r => r.outcome === 'refused').length };
    return write(async tx => {
      const applied = { by: op.actor.personId, at: tx.now().toISOString(), ...tally };
      const fresh = await tx.get('heritageImports', b.id);
      await tx.update('heritageImports', b.id, { status: fresh!.status }, { status: 'applied', rows, applied });
      await tx.append(event(op, 'allowed', place, b.id, { importNumber: b.number, ...tally }));
      return { batch: { ...b, status: 'applied' as const, rows, applied } };
    });
  }

  // ---- M15-02 journal postings and external notices (system work, after the change commits, and in the sweep). ----
  async function post(tx: HospitalityTx, inc: HeritageIncident, kind: 'writeOff' | 'claim', amountMinor: number, refs: Record<string, string>) {
    const map = heritageAccounts[kind];
    const at = tx.now();
    const e: HospitalityJournalEntry = { id: randomUUID(), institution: inc.institution, jurisdiction: inc.jurisdiction, sourceKey: (kind === 'writeOff' ? 'writeoff:' : 'claim:') + inc.id, kind: kind === 'writeOff' ? 'heritage_write_off' : 'heritage_claim_settled',
      module: 'shared', businessDay: istDay(at), postedAt: at.toISOString(), postedBy: systemActor, totalMinor: amountMinor, refs: { incident: inc.number, registerNumber: inc.registerNumber, ...refs },
      lines: [{ account: map.debit[0], name: map.debit[1], debitMinor: amountMinor, creditMinor: 0 }, { account: map.credit[0], name: map.credit[1], debitMinor: 0, creditMinor: amountMinor }],
      memo: kind === 'writeOff' ? `Write-off of ${inc.registerNumber} on closure of ${inc.number}` : `Insurance claim settled for ${inc.number}`, mapVersion: heritageMapVersion, ...(inc.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('heritageJournal', e) === 'duplicate') return null;
    await tx.append(systemEvent('heritage.journal.post', inc.institution, inc.jurisdiction, e.id, at, { sourceKey: e.sourceKey, kind: e.kind, incidentNumber: inc.number, amountMinor, mapVersion: heritageMapVersion }));
    return e;
  }
  async function queueNotice(tx: HospitalityTx, inc: HeritageIncident, recipient: HeritageNotice['recipient'], trigger: HeritageNotice['trigger']) {
    const at = tx.now().toISOString();
    const n: HeritageNotice = { id: randomUUID(), institution: inc.institution, jurisdiction: inc.jurisdiction, dedupeKey: ['heritage-notice', inc.id, recipient, trigger].join(':'), incidentId: inc.id, incidentNumber: inc.number,
      registerNumber: inc.registerNumber, recipient, trigger, status: channel ? 'queued' : 'held', attempts: 0, nextAttemptAt: at, createdAt: at, simulated: !!channel, ...(inc.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('heritageNotices', n) === 'duplicate') return null;
    await tx.append(systemEvent('heritage.notice.queue', inc.institution, inc.jurisdiction, n.id, tx.now(), { incidentNumber: inc.number, recipient, trigger, status: n.status }));
    return n;
  }
  // Postings and notices owed by one incident, idempotent: run after a close or claim decision and again by the sweep.
  async function settleIncident(incidentId: string) {
    const inc = await store.get('heritageIncidents', incidentId);
    if (!inc) return { posted: 0, queued: 0 };
    const { settings: s } = await settingsOf(await templeOf(inc.institution));
    const v = await store.get('valuables', inc.valuableId);
    const value = v ? valueOf(v) : 0;
    const big = value >= s.ministryEscalationRupees * 100;
    return hosp.transact(async tx => {
      let posted = 0, queued = 0;
      const want = (r: HeritageNotice['recipient']) => s.noticeRecipients.includes(r);
      if (inc.kind !== 'damage' && want('police')) queued += (await queueNotice(tx, inc, 'police', 'reported')) ? 1 : 0;
      if (big && want('ministry')) queued += (await queueNotice(tx, inc, 'ministry', 'reported')) ? 1 : 0;
      if (inc.status === 'written_off') {
        const amount = value;
        if (s.postWriteOffs && amount > 0) posted += (await post(tx, inc, 'writeOff', amount, { approvedBy: inc.closure?.by ?? '' })) ? 1 : 0;
        if (want('ministry')) queued += (await queueNotice(tx, inc, 'ministry', 'written_off')) ? 1 : 0;
        if (inc.claim && want('insurer')) queued += (await queueNotice(tx, inc, 'insurer', 'written_off')) ? 1 : 0;
      }
      if (inc.claim?.status === 'settled' && (inc.claim.settledMinor ?? 0) > 0) {
        if (s.postWriteOffs) posted += (await post(tx, inc, 'claim', inc.claim.settledMinor!, { insurerRef: inc.claim.insurerRef, coverage: inc.claim.coverageNumber })) ? 1 : 0;
      }
      return { posted, queued };
    });
  }
  async function deliverNotices(now: Date) {
    if (!channel) return { sent: 0, failed: 0 };
    let sent = 0, failed = 0;
    const due = (await hosp.find('heritageNotices', { status: 'queued' }, 1000)).filter(n => n.nextAttemptAt <= now.toISOString());
    for (const n of due) {
      const { settings: s } = await settingsOf(await templeOf(n.institution));
      let ref: string | null = null, error = '';
      try { ref = (await channel.send({ recipient: n.recipient, incidentNumber: n.incidentNumber, registerNumber: n.registerNumber, trigger: n.trigger })).ref; } catch (e) { error = (e as Error).message.slice(0, 80); }
      const attempts = n.attempts + 1;
      const set: Partial<HeritageNotice> = ref ? { status: 'sent', attempts, sentAt: now.toISOString(), providerRef: ref }
        : attempts >= s.noticeMaxAttempts ? { status: 'failed', attempts, lastError: error } : { attempts, lastError: error, nextAttemptAt: new Date(now.getTime() + 2 ** attempts * 60_000).toISOString() };
      await hosp.transact(async tx => {
        if (!await tx.update('heritageNotices', n.id, { status: 'queued', attempts: n.attempts }, set)) return;
        await tx.append(systemEvent(ref ? 'heritage.notice.sent' : 'heritage.notice.attempt', n.institution, n.jurisdiction, n.id, now, { incidentNumber: n.incidentNumber, recipient: n.recipient, attempts,
          ...(ref ? { providerRef: ref } : { error, status: set.status ?? 'queued' }), simulated: true }, ref ? 'allowed' : 'denied'));
      });
      if (ref) sent++; else if (set.status === 'failed') failed++;
    }
    return { sent, failed };
  }
  // A custodian or approver re-queues a notice that ran out of attempts.
  async function retryNotice(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'heritage.notice.retry');
    const n = typeof body.notice === 'string' && uuidPattern.test(body.notice) ? await hosp.get('heritageNotices', body.notice) : null;
    await require(op, [P.custody, P.approve, P.insure], n ? placeOf(n) : null, n?.id);
    if (n!.status !== 'failed') return refuse(op, 'invalid_notice_state', 409, placeOf(n!), n!.id, { status: n!.status });
    return write(async tx => {
      await tx.update('heritageNotices', n!.id, { status: 'failed' }, { status: 'queued', attempts: 0, nextAttemptAt: tx.now().toISOString() }, ['lastError']);
      await tx.append(event(op, 'allowed', placeOf(n!), n!.id, { incidentNumber: n!.incidentNumber, recipient: n!.recipient }));
      return { notice: { ...n!, status: 'queued' as const, attempts: 0 } };
    });
  }
  async function sweep(now = ctx.core.clock()) {
    let posted = 0, queued = 0;
    const active = (await hosp.find('modules', {}, 5000)).filter(m => m.module === 'heritage' && m.state === 'active');
    for (const m of active) {
      for (const inc of await store.find('heritageIncidents', { institution: m.templeId }, 5000)) {
        const r = await settleIncident(inc.id);
        posted += r.posted; queued += r.queued;
      }
    }
    return { posted, queued, ...(await deliverNotices(now)) };
  }

  // ---- M15-03 archives. ----
  async function eligible(institution: string, cutoffDay: string) {
    const out: { kind: ArchKind; record: Record<string, unknown> }[] = [];
    for (const k of fundKinds) for (const r of await store.find(k, { institution }, 10000) as unknown as Record<string, unknown>[]) if (closedStates[k].includes(String(r.status)) && dayOf(r) && dayOf(r) <= cutoffDay) out.push({ kind: k, record: r });
    for (const k of hospKinds) for (const r of await hosp.find(k, { institution }, 10000) as unknown as Record<string, unknown>[]) if (closedStates[k].includes(String(r.status)) && dayOf(r) && dayOf(r) <= cutoffDay) out.push({ kind: k, record: r });
    const archived = new Set((await hosp.find('heritageArchives', { institution }, 1000)).flatMap(a => a.entries.map(e => e.kind + ':' + e.id)));
    return out.filter(x => !archived.has(x.kind + ':' + String(x.record.id))).sort((a, b) => (a.kind + String(a.record.id)).localeCompare(b.kind + String(b.record.id)));
  }
  const sealers = [P.approve, P.authorise];
  async function sealArchive(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'heritage.archive.seal');
    const temple = await templeFor(op);
    const place = placeOf({ institution: temple.id, jurisdiction: temple.jurisdiction });
    if (!sealers.some(p => can(op, p, place, readAs(op)))) return refuse(op, 'permission_denied', 403, place, temple.id);
    const { s } = await gate(op, temple.id);
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    if (!requestKey) return refuse(op, 'invalid_archive', 400, place, temple.id);
    const again = (await hosp.find('heritageArchives', { institution: temple.id, requestKey }, 1))[0];
    if (again) return { archive: summary(again), replayed: true };
    const cutoffDay = addDays(istDay(op.at), -s.settings.archiveAfterDays);
    const records = await eligible(temple.id, cutoffDay);
    if (!records.length) return refuse(op, 'nothing_to_archive', 409, place, temple.id, { cutoffDay });
    let chain = 'genesis';
    const entries = records.map(({ kind, record }) => { const h = sha(record); chain = sha(chain + ':' + h); return { kind, id: String(record.id), number: numberOf(record), sha256: h, chain }; });
    return write(async tx => {
      const a: HeritageArchive = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await number(tx, temple.id, 'JAR'), requestKey, cutoffDay, sealedBy: op.actor.personId,
        sealedAt: op.at.toISOString(), retainUntil: addDays(istDay(op.at), Math.round(s.settings.archiveRetentionYears * 365.25)), entries, payload: records.map(r => ({ kind: r.kind, record: r.record })), root: chain, restores: [], ...synthetic(op) };
      if (await tx.insert('heritageArchives', a) === 'duplicate') throw new FundRefusal('archive_conflict', 409);
      const kinds: Record<string, number> = {};
      for (const e of entries) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
      await tx.append(event(op, 'allowed', place, a.id, { archiveNumber: a.number, records: entries.length, root: 'sha-' + chain.slice(0, 32), cutoffDay, ...Object.fromEntries(Object.entries(kinds).map(([k, n]) => ['n_' + k, n])) }));
      return { archive: summary(a), replayed: false };
    });
  }
  const summary = (a: HeritageArchive) => { const { payload: _p, ...rest } = a; void _p; return { ...rest, records: a.entries.length }; };
  function check(a: HeritageArchive) {
    let chain = 'genesis';
    const bad: string[] = [];
    a.entries.forEach((e, i) => {
      const p = a.payload[i];
      const h = p && p.kind === e.kind && String(p.record.id) === e.id ? sha(p.record) : 'missing';
      chain = sha(chain + ':' + h);
      if (h !== e.sha256 || chain !== e.chain) bad.push(e.kind + ':' + e.number);
    });
    return { intact: !bad.length && chain === a.root, mismatches: bad };
  }
  async function loadArchive(op: Operation, id: unknown) {
    const a = typeof id === 'string' && uuidPattern.test(id) ? await hosp.get('heritageArchives', id) : null;
    const place = a ? placeOf(a) : undefined;
    if (!a || !reader(op, place!)) return refuse(op, 'permission_denied', 403, place, a?.id);
    return a;
  }
  async function verifyArchive(session: string, id: unknown) {
    const op = await operation(session, 'heritage.archive.verify');
    const a = await loadArchive(op, id);
    const r = check(a);
    await hosp.record(event(op, r.intact ? 'allowed' : 'denied', placeOf(a), a.id, { archiveNumber: a.number, intact: r.intact, mismatches: r.mismatches.length }));
    return { archive: summary(a), ...r };
  }
  // Restore puts back records missing from the live store, only from a bundle that verifies; a record still present is left as it is.
  async function restoreArchive(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'heritage.archive.restore');
    const a = await loadArchive(op, body.archive);
    const place = placeOf(a);
    if (!sealers.some(p => can(op, p, place, readAs(op)))) return refuse(op, 'permission_denied', 403, place, a.id);
    await gate(op, a.institution, a.id);
    const r = check(a);
    if (!r.intact) return refuse(op, 'archive_tampered', 409, place, a.id, { mismatches: r.mismatches.length });
    const only = typeof body.kind === 'string' && (fundKinds as readonly string[]).concat(hospKinds).includes(body.kind) ? body.kind : null;
    let restored = 0, present = 0;
    const kinds = new Set<string>();
    for (const { kind, record } of a.payload) {
      if (only && kind !== only) continue;
      const fund = (fundKinds as readonly string[]).includes(kind);
      const live = fund ? await store.get(kind as typeof fundKinds[number], String(record.id)) : await hosp.get(kind as Kind, String(record.id));
      if (live) { present++; continue; }
      const res = fund ? await store.transact(async tx => tx.insert(kind as typeof fundKinds[number], record as never)) : await hosp.transact(async tx => tx.insert(kind as Kind, record as never));
      if (res === 'saved') { restored++; kinds.add(kind); } else present++;
    }
    return write(async tx => {
      const entry = { by: op.actor.personId, at: op.at.toISOString(), restored, present, kinds: [...kinds].join(',') };
      const fresh = await tx.get('heritageArchives', a.id);
      await tx.update('heritageArchives', a.id, { root: a.root }, { restores: [...(fresh?.restores ?? []), entry] });
      await tx.append(event(op, 'allowed', place, a.id, { archiveNumber: a.number, restored, present, ...(only ? { kind: only } : {}) }));
      return { archive: summary({ ...a, restores: [...a.restores, entry] }), restored, present };
    });
  }

  // ---- Overview for the records screen. ----
  async function overview(session: string) {
    const op = await operation(session, 'heritage.records.read');
    const temple = await templeFor(op);
    const place = placeOf({ institution: temple.id, jurisdiction: temple.jurisdiction });
    if (!reader(op, place)) return refuse(op, 'permission_denied', 403, place, temple.id);
    const eff = await settingsOf(temple);
    const by = <T extends { institution: string }>(xs: T[]) => xs.filter(x => x.institution === temple.id);
    const appraisals = by(await hosp.find('heritageAppraisals', { institution: temple.id }, 1000)).map(meta).sort((x, y) => y.uploadedAt.localeCompare(x.uploadedAt));
    const imports = (await hosp.find('heritageImports', { institution: temple.id }, 500)).sort((x, y) => y.stagedAt.localeCompare(x.stagedAt));
    const journal = (await hosp.find('heritageJournal', { institution: temple.id }, 2000)).sort((x, y) => y.postedAt.localeCompare(x.postedAt));
    const notices = (await hosp.find('heritageNotices', { institution: temple.id }, 2000)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    const archives = (await hosp.find('heritageArchives', { institution: temple.id }, 500)).map(summary).sort((x, y) => y.sealedAt.localeCompare(x.sealedAt));
    const cutoffDay = addDays(istDay(op.at), -eff.settings.archiveAfterDays);
    await hosp.record(event(op, 'allowed', place, temple.id, { appraisals: appraisals.length, imports: imports.length, journal: journal.length, notices: notices.length, archives: archives.length }));
    const valuables = (await store.find('valuables', { institution: temple.id }, 5000)).filter((v: Valuable) => v.heritage).map((v: Valuable) => ({ id: v.id, registerNumber: v.registerNumber ?? v.id, description: v.description, valueMinor: valueOf(v) }));
    return { temple: { id: temple.id, name: temple.name }, today: istDay(op.at), settings: eff.settings, sources: eff.sources, missing: eff.missing, productionReady: eff.productionReady, appraisals, imports, journal, notices, archives,
      archivable: (await eligible(temple.id, cutoffDay)).length, cutoffDay, valuables, me: op.actor.personId,
      can: { appraise: can(op, P.value, place), stage: can(op, P.custody, place), review: can(op, P.custody, place) || can(op, P.value, place), seal: sealers.some(p => can(op, p, place, readAs(op))) }, channel: channel ? 'simulator' : 'none' };
  }

  return { uploadEvidence, readEvidence, intakeFiles, linkIntakeFiles, filesOf, attachAppraisal, readAppraisal, currentAppraisal, stageImport, reviewImport, applyImport, settleIncident, deliverNotices, retryNotice, sweep, sealArchive, verifyArchive, restoreArchive, overview, check };
}
export type HeritageRecords = ReturnType<typeof makeHeritageRecords>;
