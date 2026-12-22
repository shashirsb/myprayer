// In-memory registry store for the isolated staff demo and journey tests. Mirrors the MongoDB store's outcomes.
import type { Account } from '../src/access.ts';
import { officerAssignment } from '../src/registry.ts';
import type { EvidenceLog } from '../src/evidence.ts';
import { applyAmendment, itmsCodesOf, registryCodeFor, serviceKinds } from '../src/registry.ts';
import type { ApplyResult, IssuedDocument, ModuleState, RegistryChange, RegistryStore, TempleRecord } from '../src/registry.ts';
import { temples as syntheticTemples, state as syntheticState, fixtureId } from './roster.ts';

const inScope = (scope: { stateScope: string; jurisdiction?: string }, item: { stateScope: string; jurisdiction: string }) =>
  item.stateScope === scope.stateScope && (!scope.jurisdiction || item.jurisdiction === scope.jurisdiction);

// `serial` is the store's write queue; the in-memory ticketing store shares it so catalogue writes and registry transitions are linearized.
export function memoryRegistry(evidence: EvidenceLog, fixtures: TempleRecord[] = [], accounts: Map<string, Account> = new Map()): RegistryStore & { temples: Map<string, TempleRecord>; documents: Map<string, IssuedDocument>; serial: <T>(run: () => Promise<T>) => Promise<T> } {
  const temples = new Map<string, TempleRecord>(fixtures.map(t => [t.id, structuredClone(t)]));
  const changes = new Map<string, RegistryChange>();
  const counters = new Map<string, number>();
  for (const t of fixtures) counters.set(t.stateScope, Math.max(counters.get(t.stateScope) ?? 0, Number(t.registryCode.slice(-6))));
  let tail: Promise<unknown> = Promise.resolve();
  const write = <T>(run: () => Promise<T>) => { const result = tail.then(run); tail = result.catch(() => undefined); return result; };
  const documents = new Map<string, IssuedDocument>();
  const copy = <T>(value: T) => structuredClone(value);
  const hasPending = (templeId: string) => [...changes.values()].some(c => c.templeId === templeId && c.status === 'pending');
  const candidate = (person: string, institution: string, role = 'executive-officer', replacing?: string) => {
    const roster = [...accounts.values()].filter(a => a.enabled);
    if (roster.some(a => a.personId !== replacing && a.assignments.some(s => s.institution === institution && s.role === role && !s.revoked))) return;
    return roster.find(a => a.personId === person);
  };
  return {
    eligibleOfficer: async (person, institution, role, replacing) => !!candidate(person, institution, role, replacing),
    temples,
    documents,
    serial: write,
    async temple(id) { const t = temples.get(id); return t ? copy(t) : null; },
    async byCode(code) { const t = [...temples.values()].find(x => x.registryCode === code); return t ? copy(t) : null; },
    async list(scope) { return [...temples.values()].filter(t => inScope(scope, t)).sort((a, b) => a.name.localeCompare(b.name)).map(copy); },
    async jurisdictions(stateScope) { return [...new Set([...temples.values()].filter(t => t.stateScope === stateScope).map(t => t.jurisdiction))].sort(); },
    async issueDocument(doc) { if (!documents.has(doc.reference)) documents.set(doc.reference, copy(doc)); },
    async document(reference) { const d = documents.get(reference); return d ? copy(d) : null; },
    async byItms(code) { const t = [...temples.values()].find(x => (x.itmsCodes ?? itmsCodesOf(x.externalIds)).includes(code)); return t ? copy(t) : null; },
    async externalIdTaken(id) { return [...temples.values()].some(t => t.externalIds.some(e => e.scheme === id.scheme && e.value === id.value)); },
    async change(id) { const c = changes.get(id); return c ? copy(c) : null; },
    // Newest first; insertion order breaks ties between changes proposed in the same millisecond.
    async changes(templeId) { return [...changes.values()].filter(c => c.templeId === templeId).reverse().sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)).map(copy); },
    async pending(scope) { return [...changes.values()].filter(c => c.status === 'pending' && inScope(scope, c)).map(copy); },
    async record(event) { await evidence.append(event); },
    propose: (change, event) => write(async () => {
      if (hasPending(change.templeId) || (change.kind === 'onboard' && temples.has(change.templeId))) return 'conflict';
      const proposal = await evidence.append(event);
      changes.set(change.id, { ...copy(change), proposalEventId: proposal.id });
      return 'saved';
    }),
    approve: (change, decision, event, at) => write(async (): Promise<ApplyResult> => {
      const current = changes.get(change.id);
      if (!current || current.status !== 'pending') return 'conflict';
      const temple = temples.get(change.templeId);
      if (change.kind === 'onboard') {
        if (temples.has(change.templeId)) return 'taken';
        const ext = change.proposed.externalIds ?? [];
        if ([...temples.values()].some(t => t.externalIds.some(e => ext.some(x => x.scheme === e.scheme && x.value === e.value)))) return 'taken';
        if (itmsCodesOf(ext).some(code => [...temples.values()].some(t => (t.itmsCodes ?? itmsCodesOf(t.externalIds)).includes(code)))) return 'taken';
      } else if (change.kind === 'amendment' && change.proposed.amendment?.itms && [...temples.values()].some(t => t.id !== change.templeId && (t.itmsCodes ?? itmsCodesOf(t.externalIds)).includes(change.proposed.amendment!.itms!))) return 'taken';
      else if (temple?.version !== change.baseVersion || (change.kind === 'activation' && temple.ticketing.state !== 'awaiting_approval')) return 'stale';
      const appointment = change.kind === 'officer' || change.kind === 'administrator';
      const field = change.kind === 'administrator' ? 'tariffAdministrator' : 'firstOfficer';
      const outgoing = change.kind === 'officer' ? change.proposed.replaces : undefined;
      const officer = appointment && candidate(change.proposed.nominee!, change.templeId, change.kind === 'administrator' ? 'appointed-administrator' : 'executive-officer', outgoing);
      if (appointment && (!officer || (outgoing ? temple?.firstOfficer !== outgoing : temple?.[field]))) return 'stale';
      await evidence.append(event);
      if (outgoing) for (const old of accounts.values()) if (old.personId === outgoing) {
        for (const seat of old.assignments) if (seat.institution === change.templeId && seat.role === 'executive-officer' && !seat.revoked) seat.revoked = true;
        old.sessionEpoch = (old.sessionEpoch ?? 0) + 1;
      }
      if (officer) officer.assignments.push(officerAssignment({ ...change, decision }, at));
      changes.set(change.id, { ...current, status: 'approved', decision });
      if (change.kind === 'onboard') {
        const seq = (counters.get(change.stateScope) ?? 0) + 1;
        counters.set(change.stateScope, seq);
        temples.set(change.templeId, { id: change.templeId, registryCode: registryCodeFor(change.stateScope, seq), externalIds: copy(change.proposed.externalIds ?? []), ...(itmsCodesOf(change.proposed.externalIds).length ? { itmsCodes: itmsCodesOf(change.proposed.externalIds) } : {}),
          ...change.proposed.profile, name: change.proposed.name!, jurisdiction: change.jurisdiction, stateScope: change.stateScope, status: 'active',
          ticketing: copy(change.proposed.ticketing), version: 1, createdAt: at, updatedAt: at, origin: 'onboarding', lastChangeId: change.id });
      } else if (change.kind === 'amendment') {
        temples.set(change.templeId, applyAmendment(temple!, change, decision, at));
      } else {
        temples.set(change.templeId, { ...temple!, ...(officer ? { [field]: officer.personId } : {}),
          ...(outgoing ? { formerOfficers: [...(temple!.formerOfficers ?? []), { personId: outgoing, endedAt: at, changeId: change.id }] } : {}), ticketing: copy(change.proposed.ticketing), version: temple!.version + 1, updatedAt: at, lastChangeId: change.id });
      }
      return 'saved';
    }),
    close: (change, decision, event, at) => write(async (): Promise<ApplyResult> => {
      const current = changes.get(change.id);
      if (!current || current.status !== 'pending') return 'conflict';
      const temple = temples.get(change.templeId);
      if (change.kind === 'activation' && (temple?.version !== change.baseVersion || temple.ticketing.state !== 'awaiting_approval')) return 'stale';
      await evidence.append(event);
      changes.set(change.id, { ...current, status: decision.outcome, decision });
      if (change.kind === 'activation') temples.set(change.templeId, { ...temple!, ticketing: { ...temple!.ticketing, state: 'configuring' }, version: temple!.version + 1, updatedAt: at, lastChangeId: change.id });
      return 'saved';
    }),
    step: (step, event) => write(async (): Promise<ApplyResult> => {
      const temple = temples.get(step.templeId);
      if (!temple || temple.version !== step.baseVersion) return 'stale';
      if (step.submit && hasPending(step.templeId)) return 'conflict';
      const logged = await evidence.append(event);
      temples.set(step.templeId, { ...temple, ticketing: copy(step.ticketing), version: temple.version + 1, updatedAt: step.at });
      if (step.submit) changes.set(step.submit.id, { ...copy(step.submit), proposalEventId: logged.id });
      return 'saved';
    }),
  };
}

// Local fixture state. Synthetic Temple A configuring with both kinds; B and C not requested. The demo temple keeps the drafting
// ability it already had in the tariff slice (configuring, both kinds).
export function fixtureTemples(at = new Date().toISOString()): TempleRecord[] {
  const seq = new Map<string, number>();
  const make = (id: string, name: string, jurisdiction: string, stateScope: string, state: ModuleState, synthetic: boolean, governmentCode?: string): TempleRecord => {
    const n = (seq.get(stateScope) ?? 0) + 1; seq.set(stateScope, n);
    return {
      id, registryCode: registryCodeFor(stateScope, n), externalIds: governmentCode ? [{ scheme: 'government', value: governmentCode }] : [],
      name, jurisdiction, stateScope, status: 'active', ticketing: { state, kinds: state === 'not_requested' ? [] : [...serviceKinds] },
      version: 1, createdAt: at, updatedAt: at, origin: 'fixture', ...(synthetic ? { synthetic: true, fixtureId } : {}),
    };
  };
  return [
    make('kabbalamma-demo', 'Kabbalamma Temple (demo)', 'ka-dist-demo', 'ka-state-demo', 'configuring', false, 'DEMO-GOV-0001'),
    make('sample-b-demo', 'Sample Temple B (demo)', 'ka-dist-demo', 'ka-state-demo', 'not_requested', false),
    make('other-demo', 'Other District Temple (demo)', 'ka-dist-other', 'ka-state-demo', 'not_requested', false),
    ...syntheticTemples.map(t => make(t.institution, t.name, t.jurisdiction, syntheticState, t.institution === 'syn-temple-a' ? 'configuring' : 'not_requested', true)),
  ];
}
