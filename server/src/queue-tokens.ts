// M03-04 / M14-01 (pre-GCP batch 6): counter queue tokens and the public call-out display.
//
// A counter person (ticket.issue at the counter; for amenity desks also the amenity supervisor, module.tasks.assign) issues a token
// for the IST day: general lane G-001, G-002 … or, for a devotee who needs assistance, the assisted lane A-001 …. "Call next" at a desk calls
// the oldest waiting token, assisted lane first while the area's priority rule is on (DS-5 assistedPriority for tickets, DS-12
// amenityAssistedPriority for amenities), else in issue order across lanes. A called token is marked served or no-show. The public display
// (/temples/{code}/queue) shows only token numbers and desks: the last DS-12 calloutRecent calls and the next waiting numbers per lane.
// Tokens never carry a name or a number.
import { randomUUID } from 'node:crypto';
import { devoteeCore } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import type { QueueToken } from './devotee-store.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, keyPattern, uuidPattern } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import { istDay } from './settlement.ts';

const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const powers: Record<QueueToken['area'], string[]> = { tickets: ['ticket.issue'], amenities: ['ticket.issue', 'module.tasks.assign'] };
const areaOf = (v: unknown): QueueToken['area'] | null => v === 'tickets' || v === 'amenities' ? v : null;
const deskPattern = /^[A-Za-z0-9 -]{1,20}$/;

export function makeQueueTokens(store: HospitalityStore, access: FundAccess, options: DevoteeOptions) {
  const dc = devoteeCore(store, access, options);
  type Op = Awaited<ReturnType<typeof dc.operation>>;
  async function staff(op: Op, area: QueueToken['area'] | null) {
    if (!area) return dc.refuse(op, 'invalid_area', 400);
    const { temple, place } = await dc.ownTemple(op, powers[area]);
    await dc.require(op, powers[area], place);
    return { temple, place, area };
  }
  const priorityOn = async (templeId: string, area: QueueToken['area']) => {
    const s = await dc.templeSettings(templeId);
    return area === 'tickets' ? s.settings.assistedPriority : s.settings.amenityAssistedPriority;
  };

  return {
    async issue(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'queue.token.issue');
      const { temple, place, area } = await staff(op, areaOf(body.area));
      const s = await dc.templeSettings(temple.id);
      const lane = body.lane === 'assisted' ? 'assisted' as const : 'general' as const;
      const assistance = Array.isArray(body.assistance) ? body.assistance.filter((x): x is string => typeof x === 'string') : [];
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const invalid = !requestKey ? 'request_key_required' : assistance.some(a => !s.settings.assistedNeeds.includes(a)) ? 'invalid_assistance' : lane === 'assisted' && !assistance.length ? 'assistance_required' : null;
      if (invalid) return dc.refuse(op, invalid, 400, place);
      return dc.guarded(op, place, undefined, async tx => {
        dc.gate(s);
        const [earlier] = await tx.find('queueTokens', { institution: temple.id, requestKey });
        if (earlier) return { token: earlier, replayed: true };
        const at = tx.now().toISOString(), day = istDay(tx.now());
        const seq = await tx.nextNumber(`${temple.id}:${area}:${day}`, lane === 'assisted' ? 'QA' : 'QG');
        const t: QueueToken = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, area, day, lane, seq, number: `${lane === 'assisted' ? 'A' : 'G'}-${String(seq).padStart(3, '0')}`,
          requestKey: requestKey!, status: 'waiting', open: true, ...(assistance.length ? { assistance } : {}), issuedBy: op.actor.personId, issuedAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'issued')], ...dc.synthetic(op) };
        if (await tx.insert('queueTokens', t) === 'duplicate') throw new Retry();
        await tx.append(dc.event(op, 'allowed', place, t.id, { number: t.number, area, lane }));
        return { token: t, replayed: false };
      });
    },
    async callNext(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'queue.token.call');
      const { temple, place, area } = await staff(op, areaOf(body.area));
      const desk = typeof body.desk === 'string' && deskPattern.test(body.desk) ? body.desk : null;
      if (!desk) return dc.refuse(op, 'invalid_desk', 400, place);
      const priority = await priorityOn(temple.id, area);
      return dc.guarded(op, place, undefined, async tx => {
        const day = istDay(tx.now()), at = tx.now().toISOString();
        const waiting = (await tx.find('queueTokens', { institution: temple.id, area, day, status: 'waiting' }))
          .sort((a, b) => (priority ? Number(b.lane === 'assisted') - Number(a.lane === 'assisted') : 0) || a.issuedAt.localeCompare(b.issuedAt) || a.seq - b.seq);
        const next = waiting[0];
        if (!next) throw new Refusal('queue_empty', 409);
        if (!await tx.update('queueTokens', next.id, { version: next.version, status: 'waiting' }, { status: 'called', desk, calledBy: op.actor.personId, calledAt: at, version: next.version + 1,
          history: [...next.history, entry(op.actor.personId, at, 'called', { desk })] })) throw new Retry();
        await tx.append(dc.event(op, 'allowed', place, next.id, { number: next.number, area, lane: next.lane, desk, priority }));
        return { token: { ...next, status: 'called' as const, desk, calledAt: at } };
      });
    },
    async close(session: string, body: Record<string, unknown>) {
      const op = await dc.operation(session, 'queue.token.close');
      const token = typeof body.token === 'string' && uuidPattern.test(body.token) ? await store.get('queueTokens', body.token) : null;
      const place = token ? { id: token.institution, jurisdiction: token.jurisdiction } : null;
      await dc.require(op, token ? powers[token.area] : ['ticket.issue'], place, typeof body.token === 'string' ? body.token.slice(0, 40) : undefined);
      const outcome = body.outcome === 'served' ? 'served' as const : body.outcome === 'no_show' ? 'no_show' as const : body.outcome === 'cancelled' ? 'cancelled' as const : null;
      if (!outcome) return dc.refuse(op, 'invalid_outcome', 400, place!, token!.id);
      if (!token!.open || (outcome !== 'cancelled' && token!.status !== 'called')) return dc.refuse(op, 'token_not_called', 409, place!, token!.id, { status: token!.status });
      return dc.guarded(op, place!, token!.id, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.update('queueTokens', token!.id, { version: token!.version }, { status: outcome, closedBy: op.actor.personId, closedAt: at, version: token!.version + 1,
          history: [...token!.history, entry(op.actor.personId, at, outcome)] }, ['open'])) throw new Retry();
        await tx.append(dc.event(op, 'allowed', place!, token!.id, { number: token!.number, outcome }));
        return { token: { ...token!, status: outcome } };
      });
    },
    // Staff board for one area of the own temple, today.
    async board(session: string, query: { area?: string | null }) {
      const op = await dc.operation(session, 'queue.token.read');
      const { temple, place, area } = await staff(op, areaOf(query.area ?? 'tickets'));
      const day = istDay(op.at);
      const tokens = (await store.find('queueTokens', { institution: temple.id, area, day }, 2000)).sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
      const s = await dc.templeSettings(temple.id);
      await store.record(dc.event(op, 'allowed', place, undefined, { area, issued: tokens.length }));
      return { temple: { id: temple.id, name: temple.name }, area, day, priority: await priorityOn(temple.id, area), assistedNeeds: s.settings.assistedNeeds, sources: s.sources, tokens };
    },
    // Public call-out display: numbers and desks only.
    async display(code: string, areaRaw: unknown) {
      const temple = await dc.byCode(code);
      const area = areaOf(areaRaw ?? 'tickets');
      if (!temple || !area) return null;
      const s = await dc.templeSettings(temple.id);
      const day = istDay(dc.clock());
      const tokens = await store.find('queueTokens', { institution: temple.id, area, day }, 2000);
      const recent = tokens.filter(t => t.calledAt).sort((a, b) => b.calledAt!.localeCompare(a.calledAt!)).slice(0, s.settings.calloutRecent);
      const waiting = (lane: QueueToken['lane']) => tokens.filter(t => t.status === 'waiting' && t.lane === lane).sort((a, b) => a.seq - b.seq);
      return { temple: { registryCode: temple.registryCode, name: temple.name }, area, day, priority: await priorityOn(temple.id, area),
        called: recent.map(t => ({ number: t.number, desk: t.desk ?? '', status: t.status })),
        waiting: { general: waiting('general').length, assisted: waiting('assisted').length, nextGeneral: waiting('general')[0]?.number ?? null, nextAssisted: waiting('assisted')[0]?.number ?? null },
        // M14-01: at the amenity desks, tonsure appointments now being served, by the number's last part only (never names).
        ...(area === 'amenities' ? { serving: (await store.find('amenityAppointments', { institution: temple.id, day }, 5000)).filter(a => a.status === 'checked-in' && a.checkedInAt)
          .sort((a, b) => b.checkedInAt!.localeCompare(a.checkedInAt!)).slice(0, s.settings.calloutRecent).map(a => ({ number: a.number.split('/').pop()!, start: a.start })) } : {}) };
    },
  };
}
export type QueueTokens = ReturnType<typeof makeQueueTokens>;
