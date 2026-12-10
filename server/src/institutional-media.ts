// Publication media files (Module 19, M19-02, rule IN-16; pre-GCP batch 10).
//
// The executive officer uploads the media file of a catalogued publication. The bytes go to private S3-compatible object storage (development:
// local SeaweedFS or the in-process store; never the web server's disk) under `institutional-media/v1/<uuid>.bin`; the record keeps the key.
//   - The type is checked from the content (PDF, MP3, MP4, JPEG, PNG signatures) and must be one IN-3 accepts; the size must be within IN-3's limit
//     and the local upload cap (5 MB through this server: larger files would need direct-to-storage uploads, not built).
//   - A publication whose file was described at cataloguing accepts only bytes with the same type, size and SHA-256 (so a cleared, published item
//     cannot be swapped); a draft without a description takes the uploaded file's description. A withdrawn publication accepts nothing.
//   - Staff of the temple who read publications may download it (audited). The public may download it only from a published, current public card of
//     a cleared publication whose permission is current, at a temple whose publications capability is active and whose IN-16 allows public download.
//   - When a publication is withdrawn, the sweep deletes its file after IN-16's retention period and records that it did.
// Upload is object first, record second: a failed record write deletes the object; the record write is fenced on the publication's version.
import { createHash, randomUUID } from 'node:crypto';
import { keyPattern } from './hospitality-core.ts';
import { Refusal, Retry, text } from './hospitality-core.ts';
import { ineligible, P, stampOf } from './institutional.ts';
import type { Ctx } from './institutional.ts';
import type { InstPublication } from './institutional-store.ts';
import { ObjectStoreError } from './object-store.ts';
import type { ObjectStore } from './object-store.ts';
import { istDay } from './settlement.ts';

export const uploadCapBytes = 5 * 1024 * 1024;
export const mediaKeyPattern = /^institutional-media\/v1\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.bin$/;
// The type the content actually is (null: none of the accepted kinds).
export function sniffMedia(b: Buffer): string | null {
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.subarray(4, 8).toString('latin1') === 'ftyp') return 'video/mp4';
  if (b.length >= 3 && (b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0))) return 'audio/mpeg';
  return null;
}
const extOf: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3' };
export const downloadName = (p: Pick<InstPublication, 'number' | 'media'>) => p.number.replace(/[^A-Za-z0-9-]+/g, '-') + '.' + (extOf[p.media?.mime ?? ''] ?? 'bin');

export function makeInstitutionalMedia(ctx: Ctx, images: ObjectStore | undefined) {
  const { store, core, loadOwn, settingsOf } = ctx;
  const { operation, event, refuse, guarded, activeIn } = core;
  const pubFacts = (p: Pick<InstPublication, 'id' | 'number' | 'kind'>) => ({ publication: p.id, publicationNumber: p.number, kind: p.kind });

  return {
    async upload(session: string, q: URLSearchParams, declaredType: string, data: Buffer) {
      const op = await operation(session, 'institutional.publication.media.upload');
      const { doc: p0, place, s } = await loadOwn(op, 'instPublications', q.get('publication'), [P.configure]);
      const requestKey = keyPattern.test(q.get('requestKey') ?? '') ? q.get('requestKey')! : null;
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, p0.id, pubFacts(p0));
      if (!s.mediaStorage) return refuse(op, 'media_storage_disabled', 409, place, p0.id, pubFacts(p0));
      if (!images) return refuse(op, 'media_storage_unavailable', 503, place, p0.id, pubFacts(p0));
      if (p0.status === 'withdrawn') return refuse(op, 'publication_withdrawn', 409, place, p0.id, pubFacts(p0));
      const sha256 = createHash('sha256').update(data).digest('hex');
      // A repeated upload of the same file under the same key is a replay.
      if (p0.media?.stored && p0.media.sha256 === sha256 && p0.history.some(h => h.action === 'media_stored' && h.detail?.requestKey === requestKey)) return { publication: p0, replayed: true };
      const limit = Math.min(s.maxMediaMb * 1_048_576, uploadCapBytes);
      const sniffed = sniffMedia(data);
      const invalid = data.length === 0 ? 'media_empty' : data.length > limit ? 'media_too_large' : !sniffed || !s.mediaMimeTypes.includes(sniffed) ? 'media_type_not_allowed'
        : declaredType && declaredType !== sniffed ? 'media_type_mismatch' : p0.media?.stored ? 'media_already_stored'
        : p0.media && (p0.media.mime !== sniffed || p0.media.sizeBytes !== data.length || p0.media.sha256 !== sha256) ? 'media_checksum_mismatch'
        : !p0.media && p0.status !== 'draft' ? 'publication_not_draft' : null;
      if (invalid) return refuse(op, invalid, invalid === 'media_too_large' ? 413 : invalid === 'media_type_not_allowed' || invalid === 'media_type_mismatch' ? 415 : ['media_already_stored', 'media_checksum_mismatch', 'publication_not_draft'].includes(invalid) ? 409 : 400,
        place, p0.id, { ...pubFacts(p0), size: data.length, declaredType: declaredType.slice(0, 40), ...(sniffed ? { detectedType: sniffed } : {}) });
      const name = p0.media?.name ?? text(q.get('name'), 3, 120) ?? downloadName({ number: p0.number, media: { name: '', mime: sniffed!, sizeBytes: 0, sha256 } });
      const key = `institutional-media/v1/${randomUUID()}.bin`;
      try { await images.put(key, data, sniffed!); }
      catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'media_storage_unavailable', 503, place, p0.id); throw error; }
      try {
        return await guarded(op, place, p0.id, async tx => {
          await activeIn(tx, p0.institution, 'publications');
          const p = await tx.get('instPublications', p0.id);
          if (!p || p.status === 'withdrawn') throw new Refusal('publication_withdrawn', 409);
          if (p.media?.stored) throw new Refusal('media_already_stored', 409);
          if (p.media && p.media.sha256 !== sha256) throw new Refusal('media_checksum_mismatch', 409);
          const at = op.at.toISOString();
          const media = { name, mime: sniffed!, sizeBytes: data.length, sha256, stored: { key, at, by: op.actor.personId } };
          const set = { media, version: p.version + 1, history: [...p.history, { at, by: op.actor.personId, action: 'media_stored', detail: { requestKey, sizeBytes: data.length } }] };
          if (!await tx.update('instPublications', p.id, { version: p.version }, set)) throw new Retry();
          await tx.append(event(op, 'allowed', place, p.id, { ...pubFacts(p), mime: sniffed!, sizeBytes: data.length, sha256, described: !!p.media }));
          return { publication: { ...p, ...set } as InstPublication, replayed: false };
        });
      } catch (error) { await images.delete(key).catch(() => undefined); throw error; }
    },

    // Staff download (temple readers of publications), audited.
    async read(session: string, id: string) {
      const op = await operation(session, 'institutional.publication.media.read');
      const { doc: p, place } = await loadOwn(op, 'instPublications', id, [...P.read], true);
      if (!p.media?.stored) return refuse(op, 'media_not_stored', 404, place, p.id, pubFacts(p));
      if (!images) return refuse(op, 'media_storage_unavailable', 503, place, p.id);
      const object = await images.get(p.media.stored.key);
      if (!object) return refuse(op, 'media_not_stored', 404, place, p.id, pubFacts(p));
      await store.record(event(op, 'allowed', place, p.id, { ...pubFacts(p), sha256: p.media.sha256, sizeBytes: p.media.sizeBytes }));
      return { body: object.body, contentType: p.media.mime, filename: downloadName(p) };
    },

    // Public download from a published card (no session): every condition is re-checked at read time. Null: not available.
    async publicRead(cardId: string) {
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(cardId) || !images) return null;
      const card = await store.get('instCards', cardId);
      if (!card || card.sourceKind !== 'publication' || card.status !== 'published' || !card.current) return null;
      const temple = await ctx.options.registry.temple(card.institution);
      if (!temple) return null;
      const eff = await settingsOf(temple), s = eff.settings;
      if (!s.publicPages || !s.publicMediaDownload || !s.mediaStorage || (ctx.production && !eff.productionReady)) return null;
      if ((await core.moduleOf(temple.id, 'publications')).state !== 'active') return null;
      const p = await store.get('instPublications', card.sourceId);
      if (!p?.media?.stored || ineligible('publication', p, istDay(core.clock()), s) || stampOf('publication', p) !== card.sourceStamp) return null;
      const object = await images.get(p.media.stored.key);
      return object ? { body: object.body, contentType: p.media.mime, filename: downloadName(p) } : null;
    },
    // Whether a published card offers a public download (for the public page).
    publicAvailable: (p: InstPublication, s: { publicMediaDownload: boolean; mediaStorage: boolean }) => !!p.media?.stored && s.publicMediaDownload && s.mediaStorage,

    // Retention: a withdrawn publication's file is deleted after IN-16's period (object first, then the record; a failed record write retries next run).
    async sweep(limit = 2000) {
      if (!images) return { erased: 0 };
      const now = core.clock();
      let erased = 0;
      for (const p of (await store.find('instPublications', { status: 'withdrawn' }, limit)).filter(x => x.media?.stored)) {
        const temple = await ctx.options.registry.temple(p.institution);
        if (!temple) continue;
        const s = (await settingsOf(temple)).settings;
        const withdrawnAt = [...p.history].reverse().find(h => h.action === 'withdrawn')?.at;
        if (!withdrawnAt || Date.parse(withdrawnAt) + s.mediaRetentionDays * 86_400_000 > now.getTime()) continue;
        try { await images.delete(p.media!.stored!.key); } catch { continue; }
        const done = await store.transact(async tx => {
          const { stored: _s, ...rest } = p.media!; void _s;
          if (!await tx.update('instPublications', p.id, { version: p.version }, { media: { ...rest, erasedAt: now.toISOString() }, version: p.version + 1 })) return false;
          await tx.append(ctx.systemEvent('institutional.publication.media.erase', p.institution, p.jurisdiction, p.id, now, { publicationNumber: p.number, sha256: p.media!.sha256, retentionDays: s.mediaRetentionDays }));
          return true;
        });
        if (done) erased++;
      }
      return { erased };
    },
  };
}
export type InstitutionalMedia = ReturnType<typeof makeInstitutionalMedia>;
