// In-memory registry store for the isolated staff demo and journey tests. Mirrors the MongoDB store's outcomes.
import type { EvidenceLog } from '../src/evidence.ts';
import { serviceKinds } from '../src/registry.ts';
import type { RegistryChange, RegistryStore, TempleRecord, TicketingState } from '../src/registry.ts';
import { temples as syntheticTemples, state as syntheticState, fixtureId } from './roster.ts';

const inScope = (scope: { stateScope: string; jurisdiction?: string }, item: { stateScope: string; jurisdiction: string }) =>
  item.stateScope === scope.stateScope && (!scope.jurisdiction || item.jurisdiction === scope.jurisdiction);

export function memoryRegistry(evidence: EvidenceLog, fixtures: TempleRecord[] = []): RegistryStore & { temples: Map<string, TempleRecord> } {
  const temples = new Map<string, TempleRecord>(fixtures.map(t => [t.id, structuredClone(t)]));
  const changes = new Map<string, RegistryChange>();
  let tail: Promise<unknown> = Promise.resolve();
  const write = <T>(run: () => Promise<T>) => { const result = tail.then(run); tail = result.catch(() => undefined); return result; };
  const copy = <T>(value: T) => structuredClone(value);
  return {
    temples,
    async temple(id) { const t = temples.get(id); return t ? copy(t) : null; },
    async list(scope) { return [...temples.values()].filter(t => inScope(scope, t)).sort((a, b) => a.name.localeCompare(b.name)).map(copy); },
    async jurisdictions(stateScope) { return [...new Set([...temples.values()].filter(t => t.stateScope === stateScope).map(t => t.jurisdiction))].sort(); },
    async change(id) { const c = changes.get(id); return c ? copy(c) : null; },
    async changes(templeId) { return [...changes.values()].filter(c => c.templeId === templeId).sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)).map(copy); },
    async pending(scope) { return [...changes.values()].filter(c => c.status === 'pending' && inScope(scope, c)).map(copy); },
    async record(event) { await evidence.append(event); },
    propose: (change, event) => write(async () => {
      if ([...changes.values()].some(c => c.templeId === change.templeId && c.status === 'pending')) return 'conflict';
      if (change.kind === 'onboard' && temples.has(change.templeId)) return 'conflict';
      const proposal = await evidence.append(event);
      changes.set(change.id, { ...copy(change), proposalEventId: proposal.id });
      return 'saved';
    }),
    approve: (change, decision, event, at) => write(async () => {
      const current = changes.get(change.id);
      if (!current || current.status !== 'pending') return 'conflict';
      if (change.kind === 'onboard' && temples.has(change.templeId)) return 'taken';
      const temple = temples.get(change.templeId);
      if (change.kind === 'ticketing' && temple?.version !== change.baseVersion) return 'stale';
      await evidence.append(event);
      changes.set(change.id, { ...current, status: 'approved', decision });
      temples.set(change.templeId, change.kind === 'onboard'
        ? { id: change.templeId, name: change.proposed.name!, jurisdiction: change.jurisdiction, stateScope: change.stateScope, status: 'active',
            ticketing: copy(change.proposed.ticketing), version: 1, createdAt: at, updatedAt: at, origin: 'onboarding', lastChangeId: change.id }
        : { ...temple!, ticketing: copy(change.proposed.ticketing), version: temple!.version + 1, updatedAt: at, lastChangeId: change.id });
      return 'saved';
    }),
  };
}

// Local fixture state. Two synthetic temples in the same district exercise both module paths: A is in setup with both kinds, B is disabled.
// The demo's own temple keeps the catalogue it already had in the tariff slice (setup, both kinds).
export function fixtureTemples(at = new Date().toISOString()): TempleRecord[] {
  const make = (id: string, name: string, jurisdiction: string, stateScope: string, state: TicketingState, synthetic: boolean): TempleRecord => ({
    id, name, jurisdiction, stateScope, status: 'active', ticketing: { state, kinds: state === 'disabled' ? [] : [...serviceKinds] },
    version: 1, createdAt: at, updatedAt: at, origin: 'fixture', ...(synthetic ? { synthetic: true, fixtureId } : {}),
  });
  return [
    make('kabbalamma-demo', 'Kabbalamma Temple (demo)', 'ka-dist-demo', 'ka-state-demo', 'setup', false),
    make('sample-b-demo', 'Sample Temple B (demo)', 'ka-dist-demo', 'ka-state-demo', 'disabled', false),
    make('other-demo', 'Other District Temple (demo)', 'ka-dist-other', 'ka-state-demo', 'disabled', false),
    ...syntheticTemples.map(t => make(t.institution, t.name, t.jurisdiction, syntheticState, t.institution === 'syn-temple-a' ? 'setup' : 'disabled', true)),
  ];
}
