// Phase 7: the paper behind a quotation (a supplier's scanned quote or photo). Only a temple buyer may attach, the bytes go to private storage (never a public URL), only the temple's own
// procurement people may read, a failed store leaves nothing behind. The same file sent again is a retry. A file never makes a quotation "verified": it is only the paper that was seen.
import { createHash, randomUUID } from 'node:crypto';
import type { FundAccess } from './fund-core.ts';
import { Refusal, hospitalityCore, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, QuotationFile } from './hospitality-store.ts';
import { ObjectStoreError } from './object-store.ts';
import type { ObjectStore } from './object-store.ts';
import { procurementPermissions } from './procurement.ts';
import { processReceiptImage } from './receipt-image-process.ts';

export const quotationLimits = { maxBytes: 5 * 1024 * 1024, perQuotation: 4 };
export const quotationFileUrl = (id: string) => `/temple/quotation-file/${encodeURIComponent(id)}`;
const safeName = (v: string | null, type: string) => (v ?? '').replace(/[^A-Za-z0-9 ._()-]/g, '').trim().slice(0, 80) || (type === 'application/pdf' ? 'quotation.pdf' : 'quotation.jpg');
const P = procurementPermissions;

export function makeQuotationEvidence(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, images?: ObjectStore) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, placeOf, synthetic } = core;
  return {
    async attach(session: string, q: URLSearchParams, declaredType: string, data: Buffer) {
      const op = await operation(session, 'procurement.quotation.evidence.upload');
      // The paper behind a quotation, or behind an emergency purchase (?emergency=): the same private storage, kept against that record's id.
      const emergency = q.get('emergency'), disposal = q.get('disposal'), id = emergency ?? disposal ?? q.get('quotation');
      const doc = id && uuidPattern.test(id) ? emergency ? await store.get('emergencyPurchases', id) : disposal ? await store.get('storeDisposals', id) : await store.get('procQuotes', id) : null;
      const place = doc ? placeOf(doc) : null;
      if (!doc) return refuse(op, 'not_found', 404);
      await require(op, disposal ? [P.receive, 'stores.issue.record'] : [P.buyer], place, id ? id.slice(0, 64) : undefined);
      if (op.actor.assignment?.institution !== doc!.institution) return refuse(op, 'permission_denied', 403, place!, doc!.id);
      const held = await store.find('quotationFiles', { institution: doc!.institution, quoteId: doc!.id }, 50);
      if (held.length >= quotationLimits.perQuotation) return refuse(op, 'too_many_files', 409, place!, doc!.id, { attached: held.length });
      const declared = declaredType.split(';')[0].trim().toLowerCase();
      let stored: { bytes: Buffer; contentType: 'image/jpeg' | 'application/pdf'; sha256: string };
      if (declared === 'application/pdf') {
        if (!data.length) return refuse(op, 'file_missing', 400, place!, doc!.id);
        if (data.length > quotationLimits.maxBytes) return refuse(op, 'file_too_large', 413, place!, doc!.id, { size: data.length });
        if (data.subarray(0, 5).toString('latin1') !== '%PDF-') return refuse(op, 'file_type_mismatch', 415, place!, doc!.id, { size: data.length });
        stored = { bytes: data, contentType: 'application/pdf', sha256: createHash('sha256').update(data).digest('hex') };
      } else {
        const processed = processReceiptImage(data, declaredType);
        if ('refused' in processed) return refuse(op, processed.refused, processed.refused === 'image_too_large' ? 413 : ['unsupported_image_type', 'unsupported_image_encoding'].includes(processed.refused) ? 415 : 400, place!, doc!.id, { size: data.length, declaredType: declaredType.slice(0, 40) });
        stored = { bytes: processed.bytes, contentType: 'image/jpeg', sha256: processed.sha256 };
      }
      if (!images) return refuse(op, 'image_storage_unavailable', 503, place!, doc!.id);
      const again = held.find(f => f.sha256 === stored.sha256);
      if (again) { const { key: _k, ...meta } = again; void _k; return { file: meta, replayed: true }; }
      const key = `quotation-evidence/v1/${randomUUID()}.${stored.contentType === 'application/pdf' ? 'pdf' : 'jpg'}`;
      try { await images.put(key, stored.bytes, stored.contentType); }
      catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, place!, doc!.id); throw error; }
      const file: QuotationFile = { id: randomUUID(), institution: doc!.institution, jurisdiction: doc!.jurisdiction, quoteId: doc!.id, name: safeName(q.get('name'), stored.contentType), key, sha256: stored.sha256,
        size: stored.bytes.length, contentType: stored.contentType, uploadedBy: op.actor.personId, uploadedAt: op.at.toISOString(), ...synthetic(op) };
      try {
        await guarded(op, place!, doc!.id, async tx => {
          if (await tx.insert('quotationFiles', file) === 'duplicate') throw new Refusal('evidence_conflict', 409);
          await tx.append(event(op, 'allowed', place!, doc!.id, { number: doc!.number, quotationFile: file.id, contentType: file.contentType, storedBytes: file.size, fileDigest: 'sha-' + file.sha256.slice(0, 16) }));
        });
      } catch (error) { await images.delete(key).catch(() => undefined); throw error; }
      const { key: _k, ...meta } = file; void _k;
      return { file: meta, replayed: false };
    },
    async read(session: string, id: string) {
      const op = await operation(session, 'procurement.quotation.evidence.read');
      const f = uuidPattern.test(id) ? await store.get('quotationFiles', id) : null;
      const place = f ? placeOf(f) : null;
      if (!f) return refuse(op, 'not_found', 404, undefined, id.slice(0, 64));
      await require(op, [P.buyer, P.approve, P.receive, 'stores.issue.record', 'finance.review', 'procurement.review', P.invoiceRecord], place, f.id, core.readAs(op));
      if (op.actor.assignment?.institution !== f.institution) return refuse(op, 'permission_denied', 403, place!, f.id);
      if (!images) return refuse(op, 'image_storage_unavailable', 503, place!, f.id);
      const object = await images.get(f.key).catch(() => null);
      if (!object) return refuse(op, 'file_unavailable', 404, place!, f.id);
      await store.record(event(op, 'allowed', place!, f.id, { quotationFile: f.id, quotation: f.quoteId }));
      return { body: object.body, contentType: f.contentType, name: f.name };
    },
    async filesOf(institution: string, quoteId: string) {
      return (await store.find('quotationFiles', { institution, quoteId }, 20)).map(({ key: _k, ...meta }) => { void _k; return meta; });
    },
  };
}
export type QuotationEvidence = ReturnType<typeof makeQuotationEvidence>;
