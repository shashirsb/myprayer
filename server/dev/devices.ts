// In-memory counters and printers for the isolated demo and tests (synthetic fixtures), including the administration store.
import type { DeviceAdminStore, DeviceAdminTx } from '../src/device-admin.ts';
import type { Counter, Printer } from '../src/devices.ts';
import type { EvidenceInput, EvidenceLog } from '../src/evidence.ts';

const copy = <T>(v: T): T => structuredClone(v);
// Printing reads the same objects, so administration changes take effect on the next print request.
export function memoryDevices(counters: Counter[], printers: Printer[], evidence?: EvidenceLog): DeviceAdminStore & { counters: Counter[]; printers: Printer[] } {
  // Each check-and-write runs without an await in between, so it is atomic in this single-threaded store.
  const update = <T extends Counter | Printer>(list: T[], institution: string, id: string, version: number, patch: Partial<T>) => {
    const found = list.find(d => d.institution === institution && d.id === id);
    if (!found || (found.version ?? 0) !== version) return false;
    Object.assign(found, patch, { version: version + 1 });
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (found as Record<string, unknown>)[k];
    return true;
  };
  const tx: DeviceAdminTx = {
    counter: async (institution, id) => copy(counters.find(c => c.institution === institution && c.id === id) ?? null),
    printer: async (institution, id) => copy(printers.find(p => p.institution === institution && p.id === id) ?? null),
    async insertCounter(c) { if (counters.some(x => x.institution === c.institution && x.id === c.id)) return false; counters.push(copy(c)); return true; },
    async insertPrinter(p) { if (printers.some(x => x.institution === p.institution && x.id === p.id)) return false; printers.push(copy(p)); return true; },
    async updateCounter(institution, id, version, patch) { return update(counters, institution, id, version, patch); },
    async updatePrinter(institution, id, version, patch) { return update(printers, institution, id, version, patch); },
    async append(event: EvidenceInput) { await evidence?.append(event); },
  };
  return {
    counters, printers,
    async counter(institution, id) { return counters.find(c => c.institution === institution && c.id === id) ?? null; },
    async printer(institution, id) { return printers.find(p => p.institution === institution && p.id === id) ?? null; },
    async printersFor(institution, counterId) { return printers.filter(p => p.institution === institution && p.counterId === counterId); },
    async listCounters(institution) { return counters.filter(c => c.institution === institution).map(copy); },
    async listPrinters(institution) { return printers.filter(p => p.institution === institution).map(copy); },
    async transact(run) { return run(tx); },
    async record(event) { await evidence?.append(event); },
  };
}
// Synthetic fixture: per temple, counter 01 with printer 01, counter 02 with printer 02, counter 03 with no printer.
export function syntheticDevices(institutions: string[], counterPrefix = 'syn-counter-', printerPrefix = 'syn-printer-') {
  const counters: Counter[] = [], printers: Printer[] = [];
  for (const institution of new Set(institutions)) {
    for (const n of ['01', '02', '03']) counters.push({ institution, id: counterPrefix + n, name: 'Counter ' + Number(n), status: 'active' });
    for (const n of ['01', '02']) printers.push({ institution, id: printerPrefix + n, counterId: counterPrefix + n, name: 'Counter ' + Number(n) + ' test printer', status: 'active', adapter: 'local-test' });
  }
  return { counters, printers };
}
