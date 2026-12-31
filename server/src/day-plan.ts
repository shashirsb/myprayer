import type { CashCheck } from './counter-tills.ts';
import type { NavGroup } from './layout.ts';

// Reminders are manual checks, never evidence of completion or authority to act.
const prompts: Record<string, [string, string]> = {
  accommodation: ['Check arrivals, departures and rooms ready for guests.', 'Check guests still due out and flag rooms awaiting cleaning.'],
  housekeeping: ['Find rooms awaiting cleaning or inspection.', 'Confirm which rooms are ready and hand over unfinished rooms.'],
  counter: ['Check unfinished sales before starting another payment.', 'Check payment status on unfinished sales. Avoid collecting twice.'],
  eticketing: ['Check today’s offerings, prices and available slots.', 'Review changes still awaiting approval before the next opening.'],
  gate: ['Check the entry window and your assigned gate.', 'Pass unresolved entry problems to the gate supervisor.'],
  funds: ['Check the fund and the latest receipt before recording money.', 'Compare receipts with collections and flag differences to the accountant.'],
  hundi: ['Check the box, seal and assigned witnesses.', 'Verify the count record and who holds the sealed collection.'],
  refunds: ['Check outstanding payment and refund requests.', 'Flag unmatched payments or refunds for the finance team.'],
  'hospitality-accounts': ['Check accommodation and meal collections.', 'Review outstanding balances and deposit differences.'],
  amenities: ['Check your service point and available capacity.', 'Check pending returns and unresolved service requests.'],
  kitchen: ['Check planned meals and ingredients needed.', 'Review meals prepared, leftovers and stock used.'],
  prasada: ['Check serving times and expected portions.', 'Compare portions issued with the recorded balance.'],
  stores: ['Review requests, deliveries and low stock.', 'Check stock movements and flag differences or partial deliveries.'],
  procurement: ['Check purchase requests and expected deliveries.', 'Identify the next approver for outstanding requests.'],
  assets: ['Review items due for inspection or return.', 'Check custody changes and flag missing items.'],
  estate: ['Review property deadlines and outstanding dues.', 'Flag unresolved dues or property deadlines for follow-up.'],
  grievances: ['Check urgent complaints and reply deadlines.', 'Confirm the next owner and deadline for each unresolved complaint.'],
  rituals: ['Check today’s timings, assignments and changes.', 'Review missed rituals and tell the ritual lead about changes.'],
  sanitation: ['Check assigned areas and rounds due.', 'Flag missed rounds and areas still needing attention.'],
  governance: ['Check case deadlines and orders needing action.', 'Verify the next date and responsible officer for open cases.'],
  staffing: ['Check shift coverage and attendance gaps.', 'Review attendance exceptions and arrange any missing cover.'],
  festivals: ['Review the event schedule and staff coverage.', 'Hand over open incidents and upcoming event duties.'],
  tenders: ['Check submission deadlines and decisions due.', 'Review upcoming deadlines and outstanding decisions.'],
  heritage: ['Check items issued and when they must be returned.', 'Check returns with the custodian and confirm who holds each outstanding item.'],
  oversight: ['Review flags and inspection deadlines.', 'Verify evidence and follow-up owners for open findings.'],
  institutions: ['Review institution requests and service schedules.', 'Identify requests awaiting a decision or follow-up.'],
  devotee: ['Review today’s visitor services and booking changes.', 'Check unresolved visitor requests and booking issues.'],
  registry: ['Check registration proposals and corrections.', 'Check who must review outstanding registry changes.'],
  districts: ['Review exceptions by district and select the relevant temple.', 'Check which temples need follow-up and by when.'],
  catalogue: ['Review proposed offerings and tariffs.', 'Check proposals awaiting review or publication.'],
  hospitality: ['Review room and meal services by temple.', 'Flag unresolved service gaps for the relevant temple.'],
  inspections: ['Check upcoming visits and overdue actions.', 'Verify visit notes and the next follow-up date.'],
  finance: ['Review collections and pending finance decisions.', 'Flag discrepancies for the responsible finance officer.'],
  performance: ['Check for service delays by temple.', 'Identify the service owner for outstanding exceptions.'],
  verification: ['Check the shared verification queue.', 'Finish outstanding checks or tell the maker what needs correcting.'],
  users: ['Check assignments and reporting contacts.', 'Flag missing role coverage to the access administrator.'],
  staff: ['Review staff access requests.', 'Check unresolved access requests and their approvers.'],
  audit: ['Confirm the scope of your review.', 'Record outstanding evidence requests through the approved process.'],
  devices: ['Check assigned devices and reported problems.', 'Tell support which devices still need attention.'],
  policies: ['Review proposed rule changes.', 'Check changes awaiting approval and their effective dates.'],
  activation: ['Check which services need setup.', 'Check activation requests and who needs to respond.'],
};

// Rank reminders only. Live work and access always come from the assignment.
const focus: Record<string, string[]> = {
  'executive-officer': ['staffing','rituals','sanitation','counter','eticketing','activation'],
  cashier: ['counter','funds'], 'ticketing-supervisor': ['counter','eticketing','devices'], 'print-operator': ['counter'],
  'gate-verifier': ['gate'], 'donation-counter-worker': ['funds'], 'hundi-counter': ['funds'],
  'accommodation-worker': ['accommodation'], 'accommodation-supervisor': ['accommodation','housekeeping'],
  housekeeper: ['housekeeping','accommodation'], 'cleaning-attendant': ['sanitation'], 'sanitation-supervisor': ['sanitation'], 'meal-worker': ['prasada'], 'kitchen-lead': ['kitchen','prasada'],
  'helpdesk-operator': ['grievances','devotee'], 'grievance-officer': ['grievances'],
  'ritual-worker': ['rituals','heritage'], 'ritual-lead': ['rituals','heritage'],
  'asset-custodian': ['assets','heritage'], 'procurement-officer': ['stores','procurement','tenders'],
  'access-administrator': ['staff','users'], 'device-support': ['devices'],
  'registry-operator': ['registry','activation'], 'registry-approver': ['registry','activation'],
  'catalogue-reviewer': ['catalogue'], 'catalogue-publisher': ['catalogue'], inspector: ['inspections','oversight'],
};

export function dayChecks(nav: NavGroup[], blocked: Set<string>, role: string) {
  return nav.flatMap(group => {
    if (group.id === 'overview' || group.closed) return [];
    const links = group.href ? [{ href: group.href, label: group.label }] : group.links ?? [];
    const preferred = role === 'housekeeper' ? '/temple/accommodation/housekeeping' :
      role === 'kitchen-lead' ? '/temple/kitchen' : role === 'hundi-counter' ? '/temple/hundi' : undefined;
    const choices = group.id === 'modules' ? links : [links.find(l => l.href === preferred) ?? links[0]].filter(Boolean);
    return choices.flatMap(link => {
      const label = group.id === 'modules' ? link.label : group.label;
      if (blocked.has(label)) return [];
      let key = group.id === 'modules' ? link.href.split('/').at(-1)! : group.id;
      if (key === 'catalogue-changes') key = 'activation';
      if (link.href.startsWith('/temple/hundi')) key = 'hundi';
      if (link.href.endsWith('/housekeeping')) key = 'housekeeping';
      if (link.href.endsWith('/kitchen')) key = 'kitchen';
      let [start, end] = prompts[key] ?? ['Review assigned work and deadlines.', 'Check outstanding requests and confirm the next owner.'];
      if (link.href.startsWith('/ministry/') && group.id !== 'modules' && !['districts','registry','catalogue','oversight'].includes(key)) {
        start = 'Review ' + label.toLowerCase() + ' across your jurisdiction. Confirm the temple before acting.';
        end = 'Check which temples still need follow-up and who will respond.';
      }
      if (key === 'counter' && role !== 'cashier') {
        start = 'Check counter requests and any outstanding handovers.';
        end = 'Review unresolved counter requests with the shift supervisor.';
      }
      if (link.href === '/temple/counter/tills') {
        start = 'Check opening cash and unresolved till handovers.';
        end = 'Review tills still awaiting a count or handover.';
      }
      if (role === 'cashier' && key === 'counter' && links.some(l => l.href === '/temple/counter/tills')) {
        start = 'Check unfinished sales and confirm your till status before accepting cash.';
        end = 'Check unfinished payments before counting cash. If your till is open, submit your count and hand it to the supervisor.';
      }
      if (role === 'print-operator' && key === 'counter') {
        start = 'Check the print queue and confirm which tickets need printing.';
        end = 'Review failed or pending prints with the E-ticket administrator.';
      }
      let owner = role;
      let href = link.href;
      const tills = links.find(l => l.href === '/temple/counter/tills');
      if (role === 'executive-officer') {
        if (key === 'staffing') start = 'Confirm who is on duty today. Arrange cover for any missing shifts before opening.';
        if (key === 'rituals') {
          start = 'Confirm the first ritual time and who will perform it. Ask the Ritual Lead to resolve any gaps.';
          owner = 'ritual-lead';
        }
        if (key === 'sanitation') {
          start = 'Check that entrances and public areas have cleaning rounds assigned. Follow up on missed rounds.';
          owner = 'module-supervisor';
        }
        if (key === 'eticketing') {
          start = 'Check today’s darshan and seva slots and prices. Ask the E-ticket administrator to confirm opening cash for each cash counter.';
          owner = 'ticketing-supervisor';
          href = links.find(l => l.href === '/temple/slots')?.href ?? href;
        }
      }
      if (tills && ['ticketing-supervisor','executive-officer'].includes(role)) {
        href = tills.href;
        owner = 'ticketing-supervisor';
        start = role === owner ? 'Check for earlier handovers. Issue opening cash to each cashier taking cash today. Ask them to count and accept it.'
          : 'Confirm the supervisor has issued opening cash and each cashier has accepted it before cash sales.';
      }
      return [{ label, start, end, href, owner, key, secondary: focus[role] ? !focus[role].includes(group.id) && !focus[role].includes(key) : false }];
    });
  });
}



export type Opening = { role: string; title: string; detail: string; href: string };
export function counterOpening(check: CashCheck, stale: boolean, station: string, contact?: string): Opening {
  const supervisor = 'ticketing-supervisor';
  const cash = (role: string, title: string, detail: string) =>
    ({ role, title, detail, href: '/temple/counter/tills' });
  if (stale) return cash(supervisor, 'Settle your earlier till', 'Settle it with the E-ticket administrator before starting a new cash shift.');
  const status = check.blocker?.status;
  if (check.till) return cash('cashier', 'Your till is open', 'You can take cash for available tickets. Check the printer before your first sale.');
  if (!check.required) return {role:'cashier',title:'Check today’s ticket availability',detail:'This counter allows cash without an open till. Check the printer before selling.',href:'/temple/counter'};
  if (status === 'issued') return cash('cashier','Count and accept your opening cash','Count the notes and coins you received. Enter the actual amount. The till opens when the amounts match.');
  if (status === 'float_disputed') return cash(supervisor,'Opening cash did not match','Ask the supervisor to cancel and reissue the opening cash. Count it again before accepting.');
  if (status === 'closing') return cash(supervisor,'Finish the handover','Give the supervisor the cash for an independent count. Wait for confirmation before starting another cash shift.');
  if (status === 'occupied') return cash(supervisor,'This counter already has a till','Ask the supervisor to confirm your counter before taking cash.');
  if (status === 'other_counter') return cash(supervisor,'Your till is at another counter','Check your assignment with the supervisor before starting here.');
  if (status !== 'missing') return cash(supervisor,'Check the unresolved till','Ask the supervisor to review its status before taking cash.');
  return cash(supervisor,'Opening cash needed', 'Ask ' + (contact || 'the E-ticket administrator') + ' to issue opening cash for ' +
    station.replace(/^syn-counter-0*/, 'Counter ') + '. Count the money and accept the amount in Cash tills. UPI or card sales can continue when slots are available.');
}
