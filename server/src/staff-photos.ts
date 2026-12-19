// Staff photos uploaded in Users & Roles (PH-1, Shashi 2026-12-19). The temple keeps each reference photo, used only for the cashier face
// check before printing. A replaced photo is kept (marked replaced) for the audit history but no longer used. Stored in the database, so
// the read-only reference folder of the local camera stack is never written.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Binary, type Db } from 'mongodb';
import type { StaffPhotos, StaffPhotoMeta } from './access.ts';

type Row = StaffPhotoMeta & { id: string; jpeg: Binary | Buffer };
export type StaffPhotoStore = StaffPhotos & { get(id: string): Promise<Buffer | null> };

function latest(rows: Row[], ids: string[]) {
  const out = new Map<string, { at: Date; by: string }>();
  for (const r of rows) {
    const seen = out.get(r.accountId);
    if (ids.includes(r.accountId) && (!seen || seen.at < r.at)) out.set(r.accountId, { at: r.at, by: r.by });
  }
  return out;
}

export function memoryStaffPhotos(check?: StaffPhotos['check']): StaffPhotoStore {
  const rows: Row[] = [];
  return {
    async save(id, jpeg, meta) { rows.push({ id, jpeg: Buffer.from(jpeg), ...meta }); },
    async get(id) { const r = rows.find(x => x.id === id); return r ? Buffer.from(r.jpeg as Buffer) : null; },
    async about(ids) { return latest(rows, ids); },
    ...(check ? { check } : {}),
  };
}

export async function mongoStaffPhotos(db: Db, check?: StaffPhotos['check']): Promise<StaffPhotoStore> {
  const photos = db.collection<Row>('staff_photo_references');
  await photos.createIndex({ id: 1 }, { unique: true, name: 'photo_id' });
  await photos.createIndex({ accountId: 1, at: -1 }, { name: 'photo_account' });
  return {
    async save(id, jpeg, meta) { await photos.insertOne({ id, jpeg: new Binary(jpeg), ...meta }); },
    async get(id) { const r = await photos.findOne({ id }); return r ? Buffer.from((r.jpeg as Binary).buffer) : null; },
    async about(ids) { return latest(await photos.find({ accountId: { $in: ids } }, { projection: { jpeg: 0 } }).toArray() as Row[], ids); },
    ...(check ? { check } : {}),
  };
}

// One clear face, checked with the same face model as the camera check (local camera stack only).
const runner = fileURLToPath(new URL('../photo-model/face.py', import.meta.url));
export function localFaceCheck(python = process.env.PHOTO_PYTHON || 'python3'): NonNullable<StaffPhotos['check']> {
  return jpeg => new Promise(accept => {
    const worker = execFile(python, [runner], { timeout: 12000, killSignal: 'SIGKILL', maxBuffer: 1024 }, (error, stdout) => {
      const out = stdout?.trim();
      accept(error ? 'unreadable' : out === 'ok' || out === 'no_face' || out === 'many_faces' ? out : 'unreadable');
    });
    worker.stdin?.on('error', () => {});
    worker.stdin?.end(jpeg);
  });
}
