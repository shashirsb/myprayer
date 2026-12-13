// M06-02 (pre-GCP batch 6): private guest identity document pictures with retention (DS-9, on top of the HX-3 guest-ID rule).
//
// At check-in the desk may attach one picture of the guest's identity document to a confirmed or checked-in booking. The picture is
// validated and re-encoded on the server (src/receipt-image-process.ts: metadata removed, resized), sealed with AES-256-GCM under the
// guest-ID key (src/guest-id.ts) and only the ciphertext is written to private object storage (S3-compatible locally: dev/local-s3.sh; the
// in-process store in the demo and tests). The database keeps metadata only. Lists never show the picture. Viewing it needs the guest-ID
// reveal permission and (DS-9 guestDocRevealReason) a stated reason; the view is evidenced and grants one read of the picture, for one
// minute, to that person only. After the retention period (check-out + DS-9 guestDocRetentionDays) the sweep deletes the object and marks
// the record erased. In development the synthetic fixture policy accepts only pictures declared as synthetic samples
// (dev/samples/guest-docs/), so a real document cannot be uploaded to a demo by mistake.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { devoteeCore } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import type { GuestDocument } from './devotee-store.ts';
import type { FundAccess } from './fund-core.ts';
import type { GuestIds } from './guest-id.ts';
import { Refusal, addDays, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import { ObjectStoreError } from './object-store.ts';
import type { ObjectStore } from './object-store.ts';
import { processReceiptImage } from './receipt-image-process.ts';
import { policyVersion } from './roles.ts';
import { istDay } from './settlement.ts';

export type GuestDocOptions = DevoteeOptions & { guestIds: GuestIds; objects?: ObjectStore };
const grantMs = 60_000;
const sha = (v: string) => createHash('sha256').update(v).digest('hex');

export function makeGuestDocuments(store: HospitalityStore, access: FundAccess, options: GuestDocOptions) {
  const dc = devoteeCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, activeIn, policy } = dc;
  const G = policy.permissions.guestId;
  const view = (d: GuestDocument) => ({ id: d.id, booking: d.bookingId, bookingNumber: d.bookingNumber, docType: d.docType, capturedBy: d.capturedBy, capturedAt: d.capturedAt,
    retainUntil: d.retainUntil, status: d.status, views: d.views, width: d.width, height: d.height, storedBytes: d.storedBytes, ruleVersion: d.ruleVersion });
  async function bookingIn(op: Awaited<ReturnType<typeof operation>>, id: unknown, permissions: string[]) {
    const booking = typeof id === 'string' && uuidPattern.test(id) ? await store.get('bookings', id) : null;
    await require(op, permissions, booking ? placeOf(booking) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
    return { booking: booking!, place: placeOf(booking!) };
  }
  async function docIn(op: Awaited<ReturnType<typeof operation>>, id: unknown, permissions: string[]) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('guestDocuments', id) : null;
    await require(op, permissions, doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
    return { doc: doc!, place: placeOf(doc!) };
  }

  return {
    // Raw image body for a booking (query: booking, docType, sample=synthetic in development).
    async attach(session: string, query: { booking: string | null; docType: string | null; sample: string | null }, declaredType: string, data: Buffer) {
      const op = await operation(session, 'accommodation.guest_doc.attach');
      const { booking, place } = await bookingIn(op, query.booking, [G.capture]);
      const s = await dc.templeSettings(booking.institution);
      if (options.production && !s.productionReady) return refuse(op, 'devotee_rules_pending', 409, place, booking.id, { rule: 'DS-9' });
      const p = await options.guestIds.policyFor(booking.institution);
      if (!p) return refuse(op, 'guest_id_policy_pending', 409, place, booking.id, { rule: 'HX-3' });
      const facts = { number: booking.number, rule: 'DS-9' };
      if (!query.docType || !p.docTypes.includes(query.docType)) return refuse(op, 'doc_type_not_allowed', 400, place, booking.id, facts);
      if (p.fixture && query.sample !== 'synthetic') return refuse(op, 'synthetic_fixture_only', 400, place, booking.id, facts);
      if (data.length > s.settings.guestDocMaxKb * 1024) return refuse(op, 'image_too_large', 413, place, booking.id, { ...facts, size: data.length, limitKb: s.settings.guestDocMaxKb });
      if (!options.objects) return refuse(op, 'image_storage_unavailable', 503, place, booking.id, facts);
      const processed = processReceiptImage(data, declaredType);
      if ('refused' in processed) {
        const status = processed.refused === 'image_too_large' ? 413 : processed.refused === 'unsupported_image_type' || processed.refused === 'unsupported_image_encoding' ? 415 : 400;
        return refuse(op, processed.refused, status, place, booking.id, { ...facts, size: data.length });
      }
      const digest = options.guestIds.keyedDigest(processed.bytes);
      const [existing] = await store.find('guestDocuments', { bookingId: booking.id }, 1);
      if (existing) {
        if (existing.imageDigest === digest && existing.capturedBy === op.actor.personId && existing.status === 'held') {
          await store.record(event(op, 'allowed', place, existing.id, { ...facts, replayed: true }));
          return { document: view(existing), replayed: true };
        }
        return refuse(op, 'guest_document_already_attached', 409, place, booking.id, facts);
      }
      const sealed = options.guestIds.sealBytes(processed.bytes);
      const objectKey = `guest-documents/v1/${randomUUID()}.bin`;
      try { await options.objects.put(objectKey, sealed.data, 'application/octet-stream'); }
      catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, place, booking.id, facts); throw error; }
      try {
        return await guarded(op, place, booking.id, async tx => {
          await activeIn(tx, booking.institution, 'accommodation', ['suspended']);
          const current = (await tx.get('bookings', booking.id))!;
          if (current.status !== 'confirmed' && current.status !== 'checked_in') throw new Refusal('booking_not_open', 409, { number: current.number, status: current.status });
          const doc: GuestDocument = { id: randomUUID(), institution: current.institution, ...(current.jurisdiction ? { jurisdiction: current.jurisdiction } : {}), bookingId: current.id,
            bookingNumber: current.number, docType: query.docType!, objectKey, storedBytes: sealed.data.length, width: processed.width, height: processed.height, imageDigest: digest,
            seal: { iv: sealed.iv, tag: sealed.tag, keyId: sealed.keyId }, capturedBy: op.actor.personId, capturedAt: tx.now().toISOString(),
            retainUntil: addDays(current.checkOut, s.settings.guestDocRetentionDays), ruleVersion: s.policy.source === 'approved' ? 'DS-9 approved' : 'DS-9 proposed',
            status: 'held', views: 0, version: 1, ...synthetic(op) };
          if (await tx.insert('guestDocuments', doc) === 'duplicate') throw new Refusal('guest_document_already_attached', 409, { number: current.number });
          // Facts only: no pixels, no document number, no camera metadata.
          await tx.append(event(op, 'allowed', place, doc.id, { ...facts, docType: doc.docType, storedBytes: doc.storedBytes, retainUntil: doc.retainUntil, sealed: true, metadataRemoved: true,
            fixture: p.fixture }));
          return { document: view(doc), replayed: false };
        });
      } catch (error) { await options.objects.delete(objectKey).catch(() => undefined); throw error; }
    },
    // The temple's guest documents (metadata only; never the picture).
    async board(session: string, only?: string) {
      const op = await operation(session, 'accommodation.guest_doc.board');
      const { place } = await dc.ownTemple(op, [G.reveal, G.capture], true);
      const docs = (await store.find('guestDocuments', { institution: place.id }, 2000)).filter(d => !only || d.id === only).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
      const s = await dc.templeSettings(place.id);
      const p = await options.guestIds.policyFor(place.id);
      await store.record(event(op, 'allowed', place, only && docs[0] ? docs[0].id : undefined, { listed: docs.length }));
      const bookings = !only && p && can(op, G.capture, place)
        ? (await store.find('bookings', { institution: place.id }, 2000)).filter(b => ['confirmed','checked_in'].includes(b.status))
          .map(b => ({ id: b.id, number: b.number, facility: b.facilityName, checkIn: b.checkIn })) : [];
      return { bookings, documents: docs.map(view), sources: s.sources, idPolicy: p ? { docTypes: p.docTypes, fixture: p.fixture, version: p.version } : null, rules: { retentionDays: s.settings.guestDocRetentionDays, maxKb: s.settings.guestDocMaxKb, reasonRequired: s.settings.guestDocRevealReason, policy: s.policy.source },
        can: { view: can(op, G.reveal, place) } };
    },
    // Step 1 of viewing: a stated reason is evidenced and grants one read of the picture, for one minute, to this person.
    async requestView(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.guest_doc.view');
      const { doc, place } = await docIn(op, body.document, [G.reveal]);
      const s = await dc.templeSettings(doc.institution);
      const reason = text(body.reason, 10, 200);
      if (s.settings.guestDocRevealReason && !reason) return refuse(op, 'reason_required', 400, place, doc.id, { number: doc.bookingNumber });
      if (doc.status !== 'held') return refuse(op, 'guest_document_erased', 404, place, doc.id, { number: doc.bookingNumber });
      const grant = randomBytes(24).toString('base64url');
      return guarded(op, place, doc.id, async tx => {
        const cur = (await tx.get('guestDocuments', doc.id))!;
        const ok = await tx.update('guestDocuments', cur.id, { version: cur.version, status: 'held' }, { views: cur.views + 1, version: cur.version + 1,
          grant: { digest: sha(grant), by: op.actor.personId, until: new Date(tx.now().getTime() + grantMs).toISOString() } });
        if (!ok) throw new Refusal('concurrent_change_retry', 409);
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.bookingNumber, docType: cur.docType, ...(reason ? { reason: redactText(reason) } : {}), view: cur.views + 1 }));
        return { document: view({ ...cur, views: cur.views + 1 }), grant };
      });
    },
    // Step 2: the picture itself, once, for the person who stated the reason, within the minute.
    async image(session: string, id: string, grant: string | null) {
      const op = await operation(session, 'accommodation.guest_doc.read');
      const { doc, place } = await docIn(op, id, [G.reveal]);
      if (doc.status !== 'held') return refuse(op, 'guest_document_erased', 404, place, doc.id);
      const g = doc.grant;
      if (!grant || !g || g.digest !== sha(grant) || g.by !== op.actor.personId || g.until < op.at.toISOString()) return refuse(op, 'view_reason_required', 403, place, doc.id, { number: doc.bookingNumber });
      const used = await store.transact(async tx => tx.update('guestDocuments', doc.id, { version: doc.version }, { version: doc.version + 1 }, ['grant']));
      if (!used) return refuse(op, 'view_reason_required', 403, place, doc.id, { number: doc.bookingNumber });
      if (!options.objects) return refuse(op, 'image_storage_unavailable', 503, place, doc.id);
      const object = await options.objects.get(doc.objectKey).catch(() => null);
      if (!object) return refuse(op, 'image_unavailable', 404, place, doc.id);
      const body = options.guestIds.unsealBytes(doc.seal, object.body);
      await store.record(event(op, 'allowed', place, doc.id, { number: doc.bookingNumber, docType: doc.docType }));
      return { body, contentType: 'image/jpeg' };
    },
    // Retention sweep: delete the object and erase the record once retention has passed (idempotent; a failed delete is retried next time).
    async purgeDue() {
      const today = istDay(dc.clock());
      let purged = 0, failed = 0;
      for (const d of (await store.find('guestDocuments', { status: 'held' }, 20000)).filter(x => x.retainUntil < today)) {
        if (options.objects) { try { await options.objects.delete(d.objectKey); } catch { failed++; continue; } }
        const done = await store.transact(async tx => {
          const at = tx.now().toISOString();
          const ok = await tx.update('guestDocuments', d.id, { version: d.version, status: 'held' }, { status: 'purged', purgedAt: at, imageDigest: '', seal: { iv: '', tag: '', keyId: '' }, version: d.version + 1 }, ['grant']);
          if (ok) await tx.append({ actor: 'system:retention-sweep', actorType: 'service', action: 'accommodation.guest_doc.purge', outcome: 'allowed', at: tx.now(), policyVersion,
            institution: d.institution, jurisdiction: d.jurisdiction, record: d.id, correlation: randomUUID(), detail: { number: d.bookingNumber, docType: d.docType, retainUntil: d.retainUntil, objectDeleted: true } });
          return ok;
        });
        if (done) purged++;
      }
      return { purged, failed };
    },
  };
}
export type GuestDocuments = ReturnType<typeof makeGuestDocuments>;
