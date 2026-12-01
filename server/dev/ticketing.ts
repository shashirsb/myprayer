// In-memory ticketing store for the isolated staff demo and journey tests.
import type { EvidenceLog } from '../src/evidence.ts';
import type { CatalogueItem, Tariff, TicketingStore } from '../src/ticketing.ts';

export function memoryTicketing(evidence: EvidenceLog): TicketingStore {
  const items = new Map<string, CatalogueItem>();
  const tariffs = new Map<string, Tariff>();
  let tail: Promise<unknown> = Promise.resolve();
  function write<T>(run: () => Promise<T>) {
    const result = tail.then(run);
    tail = result.catch(() => undefined);
    return result;
  }
  return {
    async list(scope, id) {
      return [...items.values()].filter(item => item.institution === scope.institution &&
        (!scope.jurisdiction || item.jurisdiction === scope.jurisdiction) && (!id || item.id === id))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    async revisions(item) { return [...tariffs.values()].filter(tariff => tariff.itemId === item.id); },
    async item(id) { return items.get(id) ?? null; },
    async tariff(id) { return tariffs.get(id) ?? null; },
    async record(event) { await evidence.append(event); },
    create: (item, event) => write(async () => { await evidence.append(event); items.set(item.id, item); }),
    propose: (tariff, event) => write(async () => {
      if ([...tariffs.values()].some(t => t.itemId === tariff.itemId && t.effectiveOn === tariff.effectiveOn)) return 'conflict';
      const proposal = await evidence.append(event);
      tariffs.set(tariff.id, { ...tariff, proposalEventId: proposal.id });
      return 'saved';
    }),
    approve: (tariff, approval, event) => write(async () => {
      if (tariffs.get(tariff.id)?.approval) return 'conflict';
      await evidence.append(event);
      tariffs.set(tariff.id, { ...tariff, approval });
      return 'saved';
    }),
  };
}
