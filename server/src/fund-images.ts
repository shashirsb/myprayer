// Optional photos in fund collection, on the same design as the e-ticket receipt photo (src/printing.ts, src/receipt-image-process.ts):
// the upload is validated, decoded, oriented, downscaled and re-encoded on the server (camera metadata such as location is dropped; the
// upload itself is never stored); only that copy goes to private object storage under a new opaque key; MongoDB keeps the key and
// non-binary facts. Reads go through an authorized, audited, uncached endpoint; no object URL is ever produced.
//  - Donation receipt photo (e.g. the cheque, DD or offering): attached by counter staff of the temple; replaceable until the receipt is
//    remitted, certified or voided, then locked. Viewing it is limited to counter and finance staff (it may show a donor).
//  - Hundi count photo (e.g. the count sheet): attached by the counting team; replaceable until the count is finalized, then locked.
// Order of writes: track the key as pending -> write the object -> reference it in one transaction (compare-and-set on the image version)
// -> retire the replaced object. A failure leaves the old reference intact or an unreferenced object that the sweep deletes.
import { randomUUID } from 'node:crypto';
import { FundRefusal, fundCore, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions, Place } from './fund-core.ts';
import { ObjectStoreError } from './object-store.ts';
import type { ObjectStore } from './object-store.ts';
import { processReceiptImage } from './receipt-image-process.ts';
import type { FundImage, FundStore } from './funds-store.ts';

export type FundImageTarget = 'donation' | 'hundi';
const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
const hundiViewers = ['hundi.count.record', 'temple.operations.read', 'finance.reconcile', 'adjustment.approve', 'asset.custody.record'];

export function makeFundImages(store: FundStore, access: FundAccess, options: FundOptions & { images?: ObjectStore }) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, require, policyOrRefuse, guarded, activeIn, readAs } = core;
  const images = options.images;
  // The record and its lock state; refusals are evidenced like every other fund action.
  async function target(op: Awaited<ReturnType<typeof operation>>, kind: FundImageTarget, ref: unknown, write: boolean) {
    const id = typeof ref === 'string' && uuidPattern.test(ref) ? ref : null;
    if (kind === 'donation') {
      const r = id ? await store.get('donations', id) : null;
      await require(op, write ? ['donation.receipt.issue'] : ['donation.receipt.issue', 'finance.reconcile'], r ? placeOf(r) : null, id ?? undefined);
      return { record: r!, place: placeOf(r!), number: r!.number, image: r!.image, locked: r!.status === 'voided' ? 'receipt_voided' : r!.remittanceId || r!.certificateId ? 'fund_image_locked' : null };
    }
    const o = id ? await store.get('openings', id) : null;
    await require(op, write ? ['hundi.count.record'] : hundiViewers, o ? placeOf(o) : null, id ?? undefined, write ? undefined : readAs(op));
    return { record: o!, place: placeOf(o!), number: o!.number, image: o!.image, locked: ['finalized', 'remitted'].includes(o!.status) ? 'fund_image_locked' : null };
  }
  // Delete an object no record references (claimed first, so a concurrent reference wins).
  async function release(key: string, states: ('pending' | 'retired' | 'deleting')[], olderThan?: string) {
    const claimed = await store.transact(async tx => {
      const obj = await tx.get('imageObjects', key);
      if (!obj || !states.includes(obj.state as never) || (olderThan && obj.state === 'pending' && obj.updatedAt > olderThan)) return false;
      const [donation] = await tx.find('donations', { 'image.key': key });
      const [opening] = await tx.find('openings', { 'image.key': key });
      if (donation || opening) { await tx.update('imageObjects', key, {}, { state: 'referenced', updatedAt: tx.now().toISOString() }); return false; }
      return tx.update('imageObjects', key, { state: obj.state }, { state: 'deleting', updatedAt: tx.now().toISOString() });
    });
    if (!claimed || !images) return false;
    try { await images.delete(key); } catch { return false; }   // stays 'deleting'; the next sweep retries
    await store.transact(tx => tx.update('imageObjects', key, { state: 'deleting' }, { state: 'deleted', updatedAt: tx.now().toISOString() }));
    return true;
  }

  return {
    core,
    async attach(session: string, kind: FundImageTarget, ref: unknown, declaredType: string, data: Buffer) {
      const op = await operation(session, kind === 'donation' ? 'funds.donation.image.attach' : 'hundi.count.image.attach');
      const t = await target(op, kind, ref, true);
      const policy = await policyOrRefuse(op, t.place);
      const facts = kind === 'donation' ? { number: t.number } : { openingNumber: t.number };
      if (policy.images[kind] === 'off') return refuse(op, 'image_not_enabled', 409, t.place, t.record.id, facts);
      if (t.locked) return refuse(op, t.locked, 409, t.place, t.record.id, { ...facts, imageVersion: t.image?.version ?? 0 });
      if (!images) return refuse(op, 'image_storage_unavailable', 503, t.place, t.record.id, facts);
      const processed = processReceiptImage(data, declaredType);
      if ('refused' in processed) {
        const status = processed.refused === 'image_too_large' ? 413 : processed.refused === 'unsupported_image_type' || processed.refused === 'unsupported_image_encoding' ? 415 : 400;
        return refuse(op, processed.refused, status, t.place, t.record.id, { ...facts, size: data.length, declaredType: declaredType.slice(0, 40) });
      }
      // Facts only: no pixels, no camera metadata, no location. The digest proves which copy was attached.
      const detail = { ...facts, storedBytes: processed.bytes.length, width: processed.width, height: processed.height, quality: processed.quality, uploadBytes: processed.source.size,
        uploadType: processed.source.contentType, orientation: processed.source.orientation, imageDigest: processed.sha256.slice(0, 16), metadataRemoved: true };
      if (t.image?.sha256 === processed.sha256) {
        await store.record(event(op, 'allowed', t.place, t.record.id, { ...detail, imageVersion: t.image.version, replayed: true }));
        return { image: t.image, replayed: true, id: t.record.id };
      }
      const at = op.at.toISOString();
      const key = `receipt-images/v1/${randomUUID()}.jpg`;
      await store.transact(tx => tx.insert('imageObjects', { key, institution: t.record.institution, owner: kind + ':' + t.record.id, state: 'pending', createdAt: at, updatedAt: at }));
      try { await images.put(key, processed.bytes, processed.contentType); }
      catch (error) {
        await release(key, ['pending']);
        if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, t.place, t.record.id, { ...facts, storeError: error.message.slice(0, 60) });
        throw error;
      }
      const image: FundImage = { key, version: (t.image?.version ?? 0) + 1, contentType: 'image/jpeg', size: processed.bytes.length, width: processed.width, height: processed.height,
        sha256: processed.sha256, attachedBy: op.actor.personId, attachedAt: at };
      const previous = t.image?.key;
      try {
        await guarded(op, t.place, t.record.id, async tx => {
          await activeIn(tx, t.record.institution);
          const expect = kind === 'donation' ? { 'image.version': t.image?.version ?? null, status: 'issued', remittanceId: null, certificateId: null }
            : { 'image.version': t.image?.version ?? null, status: ['counting', 'awaiting_witness', 'ready'] };
          const ok = kind === 'donation' ? await tx.update('donations', t.record.id, expect, { image }) : await tx.update('openings', t.record.id, expect, { image });
          if (!ok) throw new FundRefusal('fund_image_changed_meanwhile', 409, facts);
          await tx.update('imageObjects', key, { state: 'pending' }, { state: 'referenced', updatedAt: at });
          if (previous) await tx.update('imageObjects', previous, {}, { state: 'retired', updatedAt: at });
          await tx.append(event(op, 'allowed', t.place, t.record.id, { ...detail, imageVersion: image.version, replaced: !!previous }));
        });
      } catch (error) {
        await release(key, ['pending']);
        throw error;
      }
      if (previous) await release(previous, ['retired']);
      return { image, replayed: false, id: t.record.id };
    },
    // The stored copy, for staff allowed to see it; each read is audited.
    async read(session: string, kind: FundImageTarget, ref: unknown) {
      const op = await operation(session, kind === 'donation' ? 'funds.donation.image.read' : 'hundi.count.image.read');
      const t = await target(op, kind, ref, false);
      const facts = kind === 'donation' ? { number: t.number } : { openingNumber: t.number };
      if (!t.image) return refuse(op, 'fund_image_missing', 404, t.place, t.record.id, facts);
      if (!images) return refuse(op, 'image_storage_unavailable', 503, t.place, t.record.id, facts);
      let object: Awaited<ReturnType<ObjectStore['get']>>;
      try { object = await images.get(t.image.key); }
      catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, t.place, t.record.id, facts); throw error; }
      if (!object) return refuse(op, 'fund_image_object_missing', 404, t.place, t.record.id, { ...facts, imageVersion: t.image.version });
      await store.record(event(op, 'allowed', t.place, t.record.id, { ...facts, imageVersion: t.image.version, imageDigest: t.image.sha256.slice(0, 16) }));
      return { contentType: t.image.contentType, data: object.body, version: t.image.version };
    },
    // Deletes replaced objects, claims left in 'deleting', and pending uploads older than the cutoff whose reference was never written.
    async sweep(pendingOlderThanMs = 15 * 60_000) {
      if (!images) return { deleted: 0 };
      const now = core.clock();
      const cutoff = new Date(now.getTime() - pendingOlderThanMs).toISOString();
      let deleted = 0;
      for (const obj of await store.find('imageObjects', { state: ['pending', 'retired', 'deleting'] }, 200)) {
        if (await release(obj.key, ['pending', 'retired', 'deleting'], obj.state === 'pending' ? cutoff : undefined)) deleted++;
      }
      return { deleted };
    },
    enabled: () => !!images,
  };
}
export type FundImages = ReturnType<typeof makeFundImages>;
