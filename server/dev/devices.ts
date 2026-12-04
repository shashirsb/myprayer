// In-memory counters and printers for the isolated demo and tests (synthetic fixtures).
import type { Counter, DeviceStore, Printer } from '../src/devices.ts';

export function memoryDevices(counters: Counter[], printers: Printer[]): DeviceStore & { counters: Counter[]; printers: Printer[] } {
  return {
    counters, printers,
    async counter(institution, id) { return counters.find(c => c.institution === institution && c.id === id) ?? null; },
    async printer(institution, id) { return printers.find(p => p.institution === institution && p.id === id) ?? null; },
    async printersFor(institution, counterId) { return printers.filter(p => p.institution === institution && p.counterId === counterId); },
  };
}
// Synthetic fixture: per temple, counter 01 with printer 01, counter 02 with printer 02, counter 03 with no printer.
export function syntheticDevices(institutions: string[], counterPrefix = 'syn-counter-', printerPrefix = 'syn-printer-') {
  const counters: Counter[] = [], printers: Printer[] = [];
  for (const institution of institutions) {
    for (const n of ['01', '02', '03']) counters.push({ institution, id: counterPrefix + n, name: 'Counter ' + Number(n), status: 'active' });
    for (const n of ['01', '02']) printers.push({ institution, id: printerPrefix + n, counterId: counterPrefix + n, name: 'Counter ' + Number(n) + ' test printer', status: 'active', adapter: 'local-test' });
  }
  return { counters, printers };
}
