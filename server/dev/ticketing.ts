// In-memory ticketing store for the isolated staff demo and journey tests.
import type { EvidenceLog } from '../src/evidence.ts';
import type { CatalogueItem, Tariff, TicketingStore } from '../src/ticketing.ts';

// `open(institution, kind)` is the module gate evaluated synchronously inside each write, so it is atomic with the write.
export function memoryTicketing(evidence: EvidenceLog, open: (institution: string, kind: string) => boolean = () => true,
  serial?: <T>(run: () => Promise<T>) => Promise<T>): TicketingStore & { items: Map<string, CatalogueItem>; write: <T>(run: () => Promise<T>) => Promise<T> } {
  const items = new Map<string, CatalogueItem>();
  const tariffs = new Map<string, Tariff>();
  let tail: Promise<unknown> = Promise.resolve();
  function write<T>(run: () => Promise<T>) {
    if (serial) return serial(run);
    const result = tail.then(run);
    tail = result.catch(() => undefined);
    return result;
  }
  return {
    items, write,
    async list(scope, id) {
      return [...items.values()].filter(item => item.institution === scope.institution &&
        (!scope.jurisdiction || item.jurisdiction === scope.jurisdiction) && (!id || item.id === id))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    async pendingTariffs(scope, today) {
      return [...tariffs.values()].filter(t => t.institution === scope.institution && (!scope.jurisdiction || t.jurisdiction === scope.jurisdiction)
        && !t.approval && t.effectiveOn >= today);
    },
    async revisions(item) { return [...tariffs.values()].filter(tariff => tariff.itemId === item.id); },
    async item(id) { return items.get(id) ?? null; },
    async tariff(id) { return tariffs.get(id) ?? null; },
    async record(event) { await evidence.append(event); },
    create: (item, event) => write(async () => {
      if (!open(item.institution, item.kind)) return 'closed' as const;
      await evidence.append(event); items.set(item.id, item); return 'saved' as const;
    }),
    propose: (tariff, event, kind) => write(async () => {
      if (!open(tariff.institution, kind)) return 'closed';
      if ([...tariffs.values()].some(t => t.itemId === tariff.itemId && t.effectiveOn === tariff.effectiveOn)) return 'conflict';
      const proposal = await evidence.append(event);
      tariffs.set(tariff.id, { ...tariff, proposalEventId: proposal.id });
      return 'saved';
    }),
    settings: (item, patch, event, kind) => write(async () => {
      if (!open(item.institution, kind)) return 'closed';
      const current = items.get(item.id);
      if (!current || (current.settingsVersion ?? 0) !== (item.settingsVersion ?? 0)) return 'conflict';
      await evidence.append(event);
      const next = { ...current, ...patch, settingsVersion: (current.settingsVersion ?? 0) + 1 };
      if (!next.pendingSetting) delete next.pendingSetting;
      items.set(item.id, next);
      return 'saved';
    }),
    verifyTariff: (tariff,check,event) => write(async()=>{
      const current=tariffs.get(tariff.id);
      if(!current || current.approval || current.workflowCheck?.id!==check.id || current.workflowCheck.state!=='waiting') return 'conflict' as const;
      await evidence.append(event);
      tariffs.set(tariff.id,{...current,workflowCheck:check});
      return 'saved' as const;
    }),
    approve: (tariff, approval, event, kind) => write(async () => {
      if (!open(tariff.institution, kind)) return 'closed';
      if (tariffs.get(tariff.id)?.approval) return 'conflict';
      await evidence.append(event);
      tariffs.set(tariff.id, { ...tariff, approval });
      return 'saved';
    }),
  };
}
