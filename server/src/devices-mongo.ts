import type { Db } from 'mongodb';
import type { Counter, DeviceStore, Printer } from './devices.ts';

const hidden = { projection: { _id: 0 } };
export async function mongoDevices(db: Db): Promise<DeviceStore> {
  const counters = db.collection<Counter>('ticketing_counters');
  const printers = db.collection<Printer>('ticketing_printers');
  await Promise.all([
    counters.createIndex({ institution: 1, id: 1 }, { unique: true, name: 'counter_per_temple' }),
    printers.createIndex({ institution: 1, id: 1 }, { unique: true, name: 'printer_per_temple' }),
    printers.createIndex({ institution: 1, counterId: 1 }),
  ]);
  return {
    counter: (institution, id) => counters.findOne({ institution, id }, hidden),
    printer: (institution, id) => printers.findOne({ institution, id }, hidden),
    printersFor: (institution, counterId) => printers.find({ institution, counterId }, hidden).sort({ id: 1 }).toArray(),
  };
}
