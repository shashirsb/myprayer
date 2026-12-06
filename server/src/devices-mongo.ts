import { MongoServerError } from 'mongodb';
import type { ClientSession, Db } from 'mongodb';
import type { DeviceAdminStore, DeviceAdminTx } from './device-admin.ts';
import type { Counter, DeviceStore, Printer } from './devices.ts';
import type { EvidenceInput } from './evidence.ts';
import { transactionRunner } from './registry-mongo.ts';

type Evidence = { append(input: EvidenceInput, session?: ClientSession): Promise<unknown> };
const hidden = { projection: { _id: 0 } };
// Counters and printers per temple. Administration changes are conditional on the record's version and commit in one transaction
// with their evidence event; refusals are evidenced outside any transaction.
export async function mongoDevices(db: Db, evidence?: Evidence): Promise<DeviceStore & DeviceAdminStore> {
  const counters = db.collection<Counter>('ticketing_counters');
  const printers = db.collection<Printer>('ticketing_printers');
  await Promise.all([
    counters.createIndex({ institution: 1, id: 1 }, { unique: true, name: 'counter_per_temple' }),
    printers.createIndex({ institution: 1, id: 1 }, { unique: true, name: 'printer_per_temple' }),
    printers.createIndex({ institution: 1, counterId: 1 }),
  ]);
  const transaction = transactionRunner(db);
  const insert = async <T extends Counter | Printer>(col: typeof counters | typeof printers, doc: T, session: ClientSession) => {
    try { await (col as unknown as { insertOne(d: T, o: object): Promise<unknown> }).insertOne({ ...doc }, { session }); return true; }
    catch (error) { if (error instanceof MongoServerError && error.code === 11000) return false; throw error; }
  };
  const update = async (col: typeof counters | typeof printers, institution: string, id: string, version: number, patch: Partial<Counter & Printer>, session: ClientSession) => {
    const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const unset = Object.fromEntries(Object.entries(patch).filter(([, v]) => v === undefined).map(([k]) => [k, '']));
    // A fixture record without a version counts as version 0.
    const filter = version === 0 ? { institution, id, $or: [{ version: 0 }, { version: { $exists: false } }] } : { institution, id, version };
    const r = await (col as typeof printers).updateOne(filter as never, { $set: { ...set, version: version + 1 }, ...(Object.keys(unset).length ? { $unset: unset } : {}) } as never, { session });
    return r.modifiedCount === 1;
  };
  return {
    counter: (institution, id) => counters.findOne({ institution, id }, hidden),
    printer: (institution, id) => printers.findOne({ institution, id }, hidden),
    printersFor: (institution, counterId) => printers.find({ institution, counterId }, hidden).sort({ id: 1 }).toArray(),
    listCounters: institution => counters.find({ institution }, hidden).sort({ id: 1 }).toArray(),
    listPrinters: institution => printers.find({ institution }, hidden).sort({ id: 1 }).toArray(),
    async transact(run) {
      if (!evidence) throw new Error('device administration needs the evidence log');
      return transaction(session => {
        const tx: DeviceAdminTx = {
          counter: (institution, id) => counters.findOne({ institution, id }, { ...hidden, session }),
          printer: (institution, id) => printers.findOne({ institution, id }, { ...hidden, session }),
          insertCounter: c => insert(counters, c, session),
          insertPrinter: p => insert(printers, p, session),
          updateCounter: (institution, id, version, patch) => update(counters, institution, id, version, patch, session),
          updatePrinter: (institution, id, version, patch) => update(printers, institution, id, version, patch, session),
          append: async event => { await evidence.append(event, session); },
        };
        return run(tx);
      });
    },
    async record(event) { await evidence?.append(event); },
  };
}
