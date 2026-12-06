// In-memory offering store for the isolated staff demo and journey tests. Shares the catalogue items and write queue of memoryTicketing.
import type { EvidenceLog } from '../src/evidence.ts';
import type { Definition, DefinitionVersion, OfferingStore } from '../src/offerings.ts';
import type { CatalogueItem } from '../src/ticketing.ts';

export function memoryOfferings(evidence: EvidenceLog, items: Map<string, CatalogueItem>, write: <T>(run: () => Promise<T>) => Promise<T>,
  open: (institution: string, kind: string) => boolean): OfferingStore & { definitionsById: Map<string, Definition> } {
  const definitions = new Map<string, Definition>();
  const versions: DefinitionVersion[] = [];
  const copy = <T>(value: T) => structuredClone(value);
  return {
    definitionsById: definitions,
    async definitions(stateScope) { return [...definitions.values()].filter(d => d.stateScope === stateScope).sort((a, b) => a.code.localeCompare(b.code)).map(copy); },
    async definition(id) { const d = definitions.get(id); return d ? copy(d) : null; },
    async versions(id) { return versions.filter(v => v.definitionId === id).map(copy); },
    async record(event) { await evidence.append(event); },
    publish: (definition, event) => write(async () => {
      const current = definitions.get(definition.id);
      if (definition.version === 1 ? !!current || [...definitions.values()].some(d => d.stateScope === definition.stateScope && d.code === definition.code)
        : current?.version !== definition.version - 1) return 'conflict';
      const logged = await evidence.append(event);
      const stored = { ...copy(definition), eventId: logged.id };
      definitions.set(definition.id, stored);
      versions.push({ ...stored, definitionId: definition.id });
      return 'saved';
    }),
    withdraw: (id, version, event) => write(async () => {
      const current = definitions.get(id);
      if (!current || current.version !== version || current.status !== 'published') return 'conflict';
      await evidence.append(event);
      definitions.set(id, { ...current, status: 'withdrawn' });
      return 'saved';
    }),
    adopt: (item, event) => write(async () => {
      if (!open(item.institution, item.kind)) return 'closed';
      if ([...items.values()].some(i => i.institution === item.institution && i.definitionId === item.definitionId)) return 'conflict';
      await evidence.append(event);
      items.set(item.id, copy(item));
      return 'saved';
    }),
    review: (item, from, to, entry, event, fenced, submission) => write(async () => {
      if (fenced && !open(item.institution, item.kind)) return 'closed';
      const current = items.get(item.id);
      const status = current?.source === 'statewide' ? 'not_required' : current?.review?.status ?? 'unreviewed';
      if (!current || !from.includes(status)) return 'conflict';
      if (submission !== undefined && current.review?.submission !== submission) return 'conflict';
      const logged = await evidence.append(event);
      items.set(item.id, { ...current, review: { status: to, history: [...(current.review?.history ?? []), { ...entry, eventId: logged.id }],
        ...(fenced ? { submission: logged.id } : {}) } });
      return 'saved';
    }),
    async submitted(templeIds) { return [...items.values()].filter(i => templeIds.includes(i.institution) && i.review?.status === 'submitted').map(copy); },
  };
}
