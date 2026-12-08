// Opt-in local demo seed for devotee grievances (module 10): the module activated at temples A and B through the two-person Ministry
// decision, then synthetic complaints created through the real services at earlier times (public page in Kannada and English, help desk),
// triaged and assigned by the help desk to a grievance officer, one answered and resolved, and unanswered ones past their deadline (one of
// them escalated). Never in tests or production: MYPRAYER_DEMO_GRIEVANCES_SEED=local with the local demo flags.
import type { FundAccess } from '../src/fund-core.ts';
import type { GrievanceOptions } from '../src/grievances.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import type { Assignment } from '../src/roles.ts';
import { assignmentFor, state } from './roster.ts';

export function demoGrievancesSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_GRIEVANCES_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}

type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { operator: string; approver: string; helpdesk: string; officer: string };
const hour = 3_600_000;
export async function seedGrievances(store: HospitalityStore, options: GrievanceOptions, temples: Temple[], people: People) {
  const now = (options.clock ?? (() => new Date()))().getTime();
  // The seed acts up to 11 days in the past; synthetic roster assignments start 24 h ago, so the seed's own copies start 30 days ago.
  const since = new Date(now - 30 * 24 * hour);
  const backdate = (a: Assignment): Assignment => ({ ...a, validFrom: since, ...(a.authority ? { authority: a.authority.map(x => ({ ...x, validFrom: since })) } : {}) });
  const as = (role: string, place: Parameters<typeof assignmentFor>[1]) => backdate(assignmentFor(role, place));
  const actors: Record<string, unknown> = { operator: { personId: people.operator, assignment: as('registry-operator', { institution: state }), synthetic: true } };
  for (const t of temples) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['approver@' + t.jurisdiction] = { personId: people.approver, assignment: { ...as('registry-approver', { institution: state, jurisdiction: t.jurisdiction }), id: 'registry-approver@' + t.jurisdiction }, synthetic: true };
    actors['desk@' + t.id] = { personId: people.helpdesk, assignment: as('helpdesk-operator', place), synthetic: true };
    actors['officer@' + t.id] = { personId: people.officer, assignment: as('grievance-officer', place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = async (institution: string) => (options.workforce ? await options.workforce(institution) : []).map(a => ({ ...a, assignments: a.assignments.map(backdate) }));
  const at = (hoursAgo: number) => makeHospitalityServices(store, access, { ...options, workforce, clock: () => new Date(now - hoursAgo * hour) });
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${++n}`;
  const created: { temple: string; reference: string; id: string }[] = [];
  for (const t of temples.slice(0, 2)) {
    if ((await store.find('grievances', { institution: t.id }, 1)).length) continue;
    const temple = (await options.registry.temple(t.id))!;
    const h0 = at(260);
    const change = await h0.accommodation.core.proposeModule('operator', { temple: t.id, module: 'grievances', state: 'active', reason: 'Seeded: devotee grievances pilot' });
    await h0.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot' });
    async function submit(hoursAgo: number, body: Record<string, unknown>) {
      const r = await at(hoursAgo).grievances.submitPublic(temple.registryCode, { requestKey: k('pub'), ...body });
      const [c] = await store.find('grievances', { institution: t.id, number: r.reference }, 1);
      created.push({ temple: t.id, reference: r.reference, id: c.id });
      return c;
    }
    // 1. Kannada complaint from the public page 10 days ago, assigned, never answered: overdue and escalated.
    const first = await submit(240, t.id === temples[0].id
      ? { language: 'kn', category: 'prasada', description: 'ಬೆಳಗಿನ ಪ್ರಸಾದ ವಿತರಣೆಯಲ್ಲಿ ಸರತಿ ಸಾಲು ತುಂಬಾ ಉದ್ದವಾಗಿತ್ತು ಮತ್ತು ಹಿರಿಯರಿಗೆ ಕುಳಿತುಕೊಳ್ಳಲು ಸ್ಥಳವಿರಲಿಲ್ಲ. (ಸಂಶ್ಲೇಷಿತ)', name: 'ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ', contactKind: 'phone', contact: '9000011111', consent: 'yes' }
      : { language: 'kn', category: 'accommodation', description: 'ವಸತಿ ಕೊಠಡಿಯಲ್ಲಿ ರಾತ್ರಿ ನೀರು ಬರಲಿಲ್ಲ. ಸ್ವಾಗತ ಕೇಂದ್ರಕ್ಕೆ ತಿಳಿಸಿದರೂ ಸ್ಪಂದನೆ ಇರಲಿಲ್ಲ. (ಸಂಶ್ಲೇಷಿತ)' });
    const officer = (await at(237).grievances.caseDetail('desk@' + t.id, first.id)).officers.find(o => o.personId === people.officer)!;
    const assignee = officer.personId + '|' + officer.assignmentId;
    const assign = async (hoursAgo: number, id: string, priority?: string) => {
      const c = (await store.get('grievances', id))!;
      return at(hoursAgo).grievances.assign('desk@' + t.id, { case: id, version: c.version, category: c.category, priority: priority ?? c.priority, assignee });
    };
    await assign(236, first.id);
    if (t.id !== temples[0].id) { await submit(1, { language: 'en', category: 'darshan', description: 'The queue display at the main gate showed the wrong waiting time this morning (synthetic).' }); continue; }
    // 2. High-priority donations complaint 4 days ago, assigned: overdue but not yet escalated.
    const second = await submit(96, { language: 'en', category: 'donations', description: 'I donated at the counter but the receipt showed a different seva name (synthetic).', contactKind: 'email', contact: 'devotee.synthetic@example.org', consent: 'yes' });
    await assign(94, second.id);
    // 3. Help-desk complaint 2 days ago, answered in time and resolved.
    const desk = await at(48).grievances.recordForDevotee('desk@' + t.id, { requestKey: k('desk'), channel: 'help-desk', language: 'en', category: 'cleanliness',
      description: 'Washrooms near the north gate were not cleaned during the evening rush (synthetic, recorded at the help desk).' });
    created.push({ temple: t.id, reference: desk.reference, id: desk.case.id });
    const assigned = await assign(47, desk.case.id);
    const responded = await at(30).grievances.respond('officer@' + t.id, { case: desk.case.id, version: assigned.case.version, requestKey: k('rsp'),
      text: 'Thank you. The cleaning roster for the north gate now includes an extra round at 6 pm, checked by the supervisor.' });
    await at(29).grievances.resolve('officer@' + t.id, { case: desk.case.id, version: responded.case.version, requestKey: k('res'), outcome: 'resolved',
      summary: 'Extra evening cleaning round added to the roster and verified on two days.' });
    // 4. A new English complaint from this morning, not yet triaged.
    await submit(2, { language: 'en', category: 'darshan', description: 'Wheelchair access to the inner queue was blocked by barricades (synthetic).' });
  }
  return created;
}
