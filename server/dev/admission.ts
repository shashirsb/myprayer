// In-memory admission store for the isolated demo and tests: the same rules as the MongoDB indexes and conditional writes; each scan
// transaction runs on the registry's serial queue and commits its scan, ticket change and evidence together, or none of them.
import { AccessError } from '../src/access.ts';
import type { Admission, AdmissionStore, AdmissionTx, Scan } from '../src/admission.ts';
import type { EvidenceInput, EvidenceLog } from '../src/evidence.ts';
import type { Ticket } from '../src/printing.ts';

type GateTicket = Ticket & Partial<Admission> & { status?: 'refunded' };
export function memoryAdmission(evidence: EvidenceLog, serial: <T>(run: () => Promise<T>) => Promise<T>, shared: { tickets: Map<string, Ticket>; clock: () => Date })
  : AdmissionStore & { scans: Map<string, Scan> } {
  const scans = new Map<string, Scan>();
  const tickets = shared.tickets as Map<string, GateTicket>;
  const copy = <T>(value: T) => structuredClone(value);
  return {
    scans,
    transact: run => serial(async () => {
      const snapshot = { scans: copy([...scans.entries()]), tickets: copy([...tickets.entries()]) };
      const staged: EvidenceInput[] = [];
      const tx: AdmissionTx = {
        now: shared.clock,
        async scan(id) { const s = scans.get(id); return s ? copy(s) : null; },
        async insertScan(scan) {
          if (scans.has(scan.scanId)) throw new AccessError(409, 'scan_in_progress');
          if (scan.outcome === 'admitted' && [...scans.values()].some(s => s.outcome === 'admitted' && s.ticketId === scan.ticketId)) throw new Error('duplicate admission');
          scans.set(scan.scanId, copy(scan));
        },
        async ticket(id) { const t = tickets.get(id); return t ? copy(t) : null; },
        async redeem(id, c, copyId, admission) {
          const t = tickets.get(id);
          if (!t || t.copy !== c || t.copyId !== copyId || t.admittedAt || t.status === 'refunded') return false;
          tickets.set(id, { ...t, ...admission });
          return true;
        },
        async lastSeq(institution, deviceId) {
          return Math.max(0, ...[...scans.values()].filter(s => s.institution === institution && s.deviceId === deviceId && s.seq !== undefined).map(s => s.seq!));
        },
        async append(e) { staged.push(e); },
      };
      try {
        const result = await run(tx);
        for (const e of staged) await evidence.append(e);
        return result;
      } catch (error) {
        scans.clear(); for (const [k, v] of snapshot.scans) scans.set(k, v);
        tickets.clear(); for (const [k, v] of snapshot.tickets) tickets.set(k, v);
        throw error;
      }
    }),
    async recent(institution, limit) { return [...scans.values()].filter(s => s.institution === institution).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).slice(0, limit).map(copy); },
    async record(event) { await evidence.append(event); },
  };
}
