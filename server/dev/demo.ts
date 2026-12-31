import { routedFunds } from '../src/workflow-verification.ts';
// Local-only demo launcher. Not part of the production image (see .dockerignore and Dockerfile).
// One shared development operator signs in with the normal password or demo OTP, passes the photo step
// (a fixture verifier, local only) and must pick one synthetic assignment explicitly.
import { randomBytes } from 'node:crypto';
import { createServer as createProbe } from 'node:net';
import type { Server } from 'node:http';
import { makeAccess } from '../src/access.ts';
import type { Account, Attempt, Audit, RosterRequest, Session, Store } from '../src/access.ts';
import { credentialService, hashStaffPassword } from '../src/credentials.ts';
import type { CredentialStore } from '../src/credentials.ts';
import { accessServer } from '../src/http.ts';
import { memoryEvidence, memoryMart } from '../src/evidence.ts';
import { memoryStaffPhotos } from '../src/staff-photos.ts';
import { localPhoto } from '../src/local-photo.ts';
import { oversightFilter } from '../src/oversight.ts';
import type { OversightStore, TempleSummary } from '../src/oversight.ts';
import { developmentAssignments } from '../src/roles.ts';
import { moduleAdministrators } from '../src/module-administrators.ts';
import type { Assignment } from '../src/roles.ts';
import { demoRefusals } from './guard.ts';
import { assignmentFor as rosterAssignment, buildRoster, temples } from './roster.ts';
import { makeTicketing } from '../src/ticketing.ts';
import { memoryTicketing } from './ticketing.ts';
import { makeRegistry, ticketingRefusal } from '../src/registry.ts';
import { fixtureTemples, memoryRegistry } from './registry.ts';
import { makeOfferings } from '../src/offerings.ts';
import { memoryOfferings } from './offerings.ts';
import { makeSlots } from '../src/slots.ts';
import { memorySlots } from './slots.ts';
import { makeBookings } from '../src/bookings.ts';
import { memoryBookings } from './bookings.ts';
import { makePrinting } from '../src/printing.ts';
import { memoryPrinting } from './printing.ts';
import { memoryObjectStore, s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { memoryDevices, syntheticDevices } from './devices.ts';
import { localTestPrinter, routingAdapter } from '../src/printer-adapter.ts';
import { makeAdmission } from '../src/admission.ts';
import { memoryAdmission } from './admission.ts';
import { localInsurerSimulator } from '../src/heritage-insurer.ts';
import { makeRefunds } from '../src/refunds.ts';
import { memoryRefunds } from './refunds.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { localRitualDelivery, makeRitualBookingLink } from '../src/ritual-bookings.ts';
import { forwardOutbox } from '../src/evidence.ts';
import { makeDeviceAdmin } from '../src/device-admin.ts';
import { makeGateDevices } from '../src/gate-devices.ts';
import { makeForwarder, memoryForwarderState } from '../src/outbox-forwarder.ts';
import { memoryPolicies } from './policies.ts';
import { memoryPrintAgents } from './print-agents.ts';
import { makePrintAgents } from '../src/print-agent.ts';
import { makePolicies } from '../src/policy.ts';
import { memoryGateDevices } from './gate-devices.ts';
import { state as syntheticState, districts as syntheticDistricts } from './roster.ts';
import { memoryFunds } from './funds.ts';
import { fundPolicyFixtures } from './fund-policy-fixtures.ts';
import { makeFunds } from '../src/funds.ts';
import { makeHundi } from '../src/hundi.ts';
import { makeFundCorrections } from '../src/fund-corrections.ts';
import { makeFundImages } from '../src/fund-images.ts';
import { makeFundCertificates } from '../src/fund-certificates.ts';
import { makeFundValuables } from '../src/fund-valuables.ts';
import { makeFundAlerts } from '../src/fund-alerts.ts';
import { makeFundBooks } from '../src/fund-books.ts';
import { makeFundOnline } from '../src/fund-online.ts';
import { makeHundiSchedule } from '../src/hundi-schedule.ts';
import { makeFundHeads } from '../src/fund-heads.ts';
import { demoFundSeedAllowed, seedFunds, syntheticCameraVerifier } from './fund-demo.ts';
import { memoryHospitality } from './hospitality.ts';
import { counterInUse } from '../src/counter-in-use.ts';
import { demoStoresSeedAllowed, seedStores } from './stores-demo.ts';
import { demoAssetsSeedAllowed, seedAssets } from './assets-demo.ts';
import { demoEstateSeedAllowed, seedEstate } from './estate-demo.ts';
import { demoGrievancesSeedAllowed, seedGrievances } from './grievances-demo.ts';
import { demoRitualsSeedAllowed, seedRituals } from './rituals-demo.ts';
import { demoSanitationSeedAllowed, seedSanitation } from './sanitation-demo.ts';
import { demoBatch8SeedAllowed, seedBatch8 } from './batch8-demo.ts';
import { demoGovernanceSeedAllowed, seedGovernance } from './governance-demo.ts';
import { demoOversightSeedAllowed, seedOversight } from './oversight-demo.ts';
import { demoFestivalSeedAllowed, seedFestival } from './festival-demo.ts';
import { demoInstitutionsSeedAllowed, seedInstitutions } from './institutional-demo.ts';
import { simulatedPortal } from '../src/tenders.ts';
import { demoTendersSeedAllowed, seedTenders } from './tenders-demo.ts';
import { demoHeritageSeedAllowed, seedHeritage } from './heritage-demo.ts';
import { demoAmenitiesSeedAllowed, seedAmenities } from './amenities-demo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { localPayoutProvider, localSmsProvider } from '../src/sanitation-simulators.ts';
import { localAccountsSandbox } from '../src/hospitality-accounts.ts';
import { razorpayGateway } from '../src/upi-gateway.ts';
import { makeUpiPayments, memoryUpiLinks, merchantsFromFile } from '../src/upi-payments.ts';
import { makeUpiSetup, maskKeyId, memoryUpiSettings, memoryVault } from '../src/upi-setup.ts';
import type { UpiMerchants, UpiPayments } from '../src/upi-payments.ts';
import { makeUpiCollect, memoryUpiCollections } from '../src/upi-collect.ts';
import type { RefundProvider } from '../src/refund-provider.ts';
import { fakeRazorpay } from './fake-razorpay.ts';

export const demoLogin = 'demo';
export const demoPhone = 'demo-000001';
export const demoDefaultPassword = 'Demo-Local-Only-2026';
export const demoPerson = 'demo-operator';
export const demoApprover = 'demo-tariff-approver';
export const demoRegistryOperator = 'demo-registry-operator';
export const demoRegistryApprover = 'demo-registry-approver';
export const demoCataloguePublisher = 'demo-catalogue-publisher';
export const demoCatalogueReviewer = 'demo-catalogue-reviewer';
export const demoTicketingSupervisor = 'demo-ticketing-supervisor';
export const demoSecondCounter = 'demo-second-counter';
// MA-1: one person holding every module's administrator role at temples A and B (a different person from the EO, so the EO step is real).
export const demoModuleAdmin = 'demo-module-admin';
export const demoFinanceApprover = 'demo-finance-approver';
// Staff and roster personas (illustrative roles; three different people so propose -> confirm -> approve keeps separation of duties).
export const demoAccessAdmin = 'demo-access-admin';
export const demoTempleSponsor = 'demo-temple-sponsor';
export const demoGrantApprover = 'demo-grant-approver';
// Asset custodian for hundi non-cash finds (a different person from the counting team).
export const demoAssetCustodian = 'demo-asset-custodian';
// Asset valuer for the hundi valuables register (neither the custodian nor the counting team).
export const demoAssetValuer = 'demo-asset-valuer';
// A second asset custodian (custody transfers are between two different custodians, neither of whom recorded the find).
export const demoSecondCustodian = 'demo-second-custodian';
// Accommodation supervisor: approves room blocks requested by the executive officer (a different person).
export const demoAccommodationSupervisor = 'demo-accommodation-supervisor';
// Asset register and maintenance (module 8): a maintenance supervisor assigns work orders; two works contractors of different (synthetic)
// vendors, each bound to its own contracted work reference; an authorised engineer (works certifier) signs off repairs.
export const demoMaintenanceSupervisor = 'demo-maintenance-supervisor';
export const demoContractor = 'demo-contractor';
export const demoSecondContractor = 'demo-second-contractor';
export const demoWorksCertifier = 'demo-works-certifier';
// Devotee grievances (module 10): a help-desk operator (records, triages and assigns), two grievance officers (case-bound assignments).
export const demoHelpdesk = 'demo-helpdesk';
// Pre-GCP batch 5 (M10-01): a second help-desk person for the two-person handovers (valuables, children and vulnerable people).
export const demoSecondHelpdesk = 'demo-second-helpdesk';
export const demoGrievanceOfficer = 'demo-grievance-officer';
export const demoSecondGrievanceOfficer = 'demo-second-grievance-officer';
// Calendar and ritual fulfilment (module 11): two priests (ritual workers at temples A and B) and a visiting priest at temple A whose
// assignment ends in three days (eligible only for rituals that end before then).
export const demoPriest = 'demo-priest';
export const demoSecondPriest = 'demo-second-priest';
export const demoVisitingPriest = 'demo-visiting-priest';
// Cleanliness and sanitation (module 12): a sanitation supervisor (schedules, reinspects, reopens) and an inspector (module-supervisor role,
// a different person), and two cleaners (housekeepers) at temples A and B.
export const demoSanitationSupervisor = 'demo-sanitation-supervisor';
export const demoSanitationInspector = 'demo-sanitation-inspector';
export const demoCleaner = 'demo-cleaner';
export const demoSecondCleaner = 'demo-second-cleaner';
// Festival control (module 13): a control-room officer (module-supervisor), two crowd marshals (crowd-worker) and two volunteers at temples A and B.
// Institutional extensions (module 19): a module supervisor who runs the day-to-day work and verifies applications (the other roles reuse existing demo logins:
// demo-priest teaches, demo-sanitation-accountant records payments, demo-helpdesk records applications, demo-approver approves).
export const demoInstitutionSupervisor = 'demo-institution-supervisor';
export const demoFestivalControl = 'demo-festival-control';
export const demoMarshal = 'demo-marshal';
export const demoSecondMarshal = 'demo-second-marshal';
export const demoVolunteer = 'demo-volunteer';
export const demoSecondVolunteer = 'demo-second-volunteer';
// Pilgrim amenities (module 14): two deposit-counter attendants (cashier role bound to amenity station 01, the first also to station 02), a parking attendant
// (cashier at the parking station), an amenities supervisor (module-supervisor) and two barbers (ritual-worker) at temples A and B.
export const demoAmenityAttendant = 'demo-amenity-attendant';
export const demoSecondAttendant = 'demo-second-attendant';
export const demoParkingAttendant = 'demo-parking-attendant';
export const demoAmenitySupervisor = 'demo-amenity-supervisor';
export const demoBarber = 'demo-barber';
export const demoSecondBarber = 'demo-second-barber';
export const amenityStations = { counter: 'syn-amenity-01', second: 'syn-amenity-02', parking: 'syn-parking-01' } as const;
const amenityLogins = [demoAmenityAttendant, demoSecondAttendant, demoParkingAttendant, demoAmenitySupervisor, demoBarber, demoSecondBarber];
// Sanitation operations (module 12 follow-up): two contract crew members of one cleaning contractor and one of another (both bound to an engagement code), an accountant
// who records invoices and releases simulated payouts, and the existing finance approver (demo-finance-approver) who approves them.
export const demoCrewOne = 'demo-crew-1';
export const demoCrewTwo = 'demo-crew-2';
export const demoCrewOutsider = 'demo-crew-outsider';
export const demoSanitationAccountant = 'demo-sanitation-accountant';
// Staff & Governance (module 17), synthetic personas (each a different person so independence rules can be tested). Ministry side: a secretariat
// officer (drafts and routes cases), two jurisdiction reviewers, a commissioner and a sanctioner (decide), three parishat members (advise).
// Temple side: a committee chair, three members, a trustee, an inspector and an auditor at temples A and B (each case-bound).
export const demoGovSecretariat = 'demo-gov-secretariat';
export const demoGovReviewer = 'demo-gov-reviewer';
export const demoGovSecondReviewer = 'demo-gov-second-reviewer';
export const demoGovCommissioner = 'demo-gov-commissioner';
export const demoGovSanctioner = 'demo-gov-sanctioner';
export const demoGovParishat = ['demo-gov-parishat-1', 'demo-gov-parishat-2', 'demo-gov-parishat-3'];
export const demoCommitteeChair = 'demo-committee-chair';
export const demoCommitteeMembers = ['demo-committee-member-1', 'demo-committee-member-2', 'demo-committee-member-3'];
export const demoTrustee = 'demo-trustee';
export const demoGovInspector = 'demo-gov-inspector';
export const demoGovAuditor = 'demo-gov-auditor';
export const demoGovSecondAuditor = 'demo-gov-second-auditor';
// Government oversight (module 18), synthetic Ministry personas (each a different person so independence rules can be tested): two deputy commissioners and an
// assistant commissioner per district, a ministry auditor per district (requests exports), a state-level oversight reader and a second inspector.
export const demoOvDeputy = 'demo-ov-deputy';
export const demoOvSecondDeputy = 'demo-ov-second-deputy';
export const demoOvAssistant = 'demo-ov-assistant';
export const demoOvAuditor = 'demo-ov-auditor';
export const demoOvStateReader = 'demo-ov-state-reader';
export const demoOvSecondInspector = 'demo-ov-second-inspector';
export const oversightLogins = [demoOvDeputy, demoOvSecondDeputy, demoOvAssistant, demoOvAuditor, demoOvStateReader, demoOvSecondInspector];
export const governanceLogins = [demoGovSecretariat, demoGovReviewer, demoGovSecondReviewer, demoGovCommissioner, demoGovSanctioner, ...demoGovParishat, demoCommitteeChair, ...demoCommitteeMembers, demoTrustee, demoGovInspector, demoGovAuditor, demoGovSecondAuditor, ...oversightLogins];
// Tenders, contracts and works (module 16): a procurement officer, four evaluation panel members and three procurement sanctioners (the third has a small
// authority instrument), and the staff of two synthetic vendors. Panel and sanctioner assignments are bound to a tender code (case) and contractor staff to the
// tender code as their work binding, one assignment per code ("<role>@temple-a:TND-1"); the vendor link is the vendor's registration reference.
export const demoTenderOfficer = 'demo-tender-officer';
export const demoTenderPanel = ['demo-tender-panel-1', 'demo-tender-panel-2', 'demo-tender-panel-3', 'demo-tender-panel-4'];
export const demoTenderSanctioners = ['demo-tender-sanctioner-1', 'demo-tender-sanctioner-2', 'demo-tender-sanctioner-3'];
export const demoTenderVendorStaff = ['demo-tender-vendor-1', 'demo-tender-vendor-2'];
export const demoTenderAccountant = 'demo-tender-accountant';
export const tenderVendorRefs = ['SYN-REG-1001', 'SYN-REG-1002'];
export const tenderCodes = ['TND-1', 'TND-2', 'TND-3', 'TND-4', 'TND-5', 'TND-6'];
// The Tenders UI contract world binds more tenders (set MYPRAYER_DEMO_MANY_TENDERS=1 before the roster is built); every other roster keeps the six above.
export const manyTenderCodes = [...tenderCodes, 'TND-7', 'TND-8', 'TND-9', 'TND-10', 'TND-11', 'TND-12', 'TND-13', 'TND-14'];
export const tenderLogins = [demoTenderOfficer, ...demoTenderPanel, ...demoTenderSanctioners, ...demoTenderVendorStaff, demoTenderAccountant];
export const crewEngagementCode = 'SYN-CREW-1';
export const crewVendorRef = 'SYN-VND-CLEAN';
export const outsiderEngagementCode = 'SYN-CREW-9';
export const outsiderVendorRef = 'SYN-VND-OTHER';
export { demoAssignments, demoTemples };

function demoAssignments(now = Date.now()): Assignment[] {
  const template = Object.fromEntries(developmentAssignments('x', 'y').map(item => [item.role, item.permissions]));
  const validFrom = new Date(now - 60000);
  const make = (id: string, role: string, scope: Partial<Assignment>, permissions = template[role]): Assignment =>
    ({ id, role, institution: 'kabbalamma-demo', validFrom, permissions, ...scope });
  return [
    make('ministry-state', 'state-oversight-reader', { institution: 'ka-state-demo' }),
    make('ministry-district', 'deputy-commissioner', { institution: 'ka-state-demo', jurisdiction: 'ka-dist-demo', caseId: 'case-demo-1' },
      ['oversight.jurisdiction.read', 'government.case.review']),
    make('temple-executive', 'executive-officer', { jurisdiction: 'ka-dist-demo' }),
    make('gate', 'gate-verifier', { station: 'gate-demo-01' }),
    make('accounts', 'accountant', {}),
    make('counter', 'cashier', { station: 'counter-demo-01' }, ['ticket.lookup', 'ticket.issue', 'ticket.print', 'ticket.reprint.request', 'refund.request']),
    make('device-support', 'device-support', {}),
    make('contractor', 'works-contractor', { workOrderId: 'wo-demo-1' }),
    make('auditor-state', 'ministry-auditor', { institution: 'ka-state-demo', caseId: 'audit-demo-1' }, ['audit.read', 'audit.export']),
    make('auditor-temple', 'auditor', { caseId: 'audit-demo-2' }, ['audit.read', 'audit.export']),
  ];
}
const demoTemples: TempleSummary[] = [
  { id: 'demo-t1', name: 'Kabbalamma Temple (demo)', institution: 'kabbalamma-demo', jurisdiction: 'ka-dist-demo', stateScope: 'ka-state-demo', inspection: 'Due', exceptions: 2 },
  { id: 'demo-t2', name: 'Sample Temple B (demo)', institution: 'sample-b-demo', jurisdiction: 'ka-dist-demo', stateScope: 'ka-state-demo', inspection: 'Current', exceptions: 0 },
  { id: 'demo-t3', name: 'Other District Temple (demo)', institution: 'other-demo', jurisdiction: 'ka-dist-other', stateScope: 'ka-state-demo', inspection: 'Current', exceptions: 1 },
];

// MYPRAYER_DEMO_ROSTER=synthetic loads the seed's super test user (every role at every synthetic tenant) instead of the seven demo assignments.
const syntheticRoster = (env: Record<string, string | undefined>) => env.MYPRAYER_DEMO_ROSTER === 'synthetic';

function requireLocal(env: Record<string, string | undefined>) {
  const refusals = demoRefusals(env);
  if (refusals.length) throw new Error('Demo mode refused: ' + refusals.join('; '));
}
// The demo's synthetic people and fixtures, shared by the in-memory demo and the local Docker stack (dev/local-stack.ts).
export function demoPersonas(env: Record<string, string | undefined>, clock: () => Date = () => new Date()) {
  const now = clock().getTime();
  // A temple summary carries its own id. Pass only scope fields so a spread cannot overwrite the role assignment id.
  const assignmentFor = (role: string, { institution, jurisdiction }: Parameters<typeof rosterAssignment>[1]) =>
    rosterAssignment(role, { institution, ...(jurisdiction ? { jurisdiction } : {}) }, now);
  const account: Account = { id: 'demo-account', personId: demoPerson, enabled: true, developmentTester: true, enrollment: 'demo-enrollment', assignments: syntheticRoster(env) ? buildRoster(now).superUser.assignments : demoAssignments(now) };
  const approvalPlaces = syntheticRoster(env) ? temples.slice(0, 2) : demoTemples.slice(0, 2);
  const approver: Account = {
    id: demoApprover, personId: demoApprover, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: approvalPlaces.map(place => assignmentFor('appointed-administrator', place)),
  };
  // Registry personas: a state-wide operator and an approver holding one jurisdiction-bound assignment per district, so cross-district refusals are testable.
  const ministryPlace = (stateScope: string, jurisdiction?: string) => ({ institution: stateScope, ...(jurisdiction ? { jurisdiction } : {}) });
  const registryAssignment = (role: string, stateScope: string, jurisdiction?: string): Assignment => {
    const base = assignmentFor(role, ministryPlace(stateScope, jurisdiction));
    return { ...base, id: role + '@' + stateScope + (jurisdiction ? '@' + jurisdiction : '') };
  };
  const registryOperator: Account = {
    id: demoRegistryOperator, personId: demoRegistryOperator, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: [registryAssignment('registry-operator', 'ka-state-demo'), registryAssignment('registry-operator', syntheticState),
      registryAssignment('registry-operator', syntheticState, syntheticDistricts[1])],
  };
  const registryApprover: Account = {
    id: demoRegistryApprover, personId: demoRegistryApprover, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: [registryAssignment('registry-approver', 'ka-state-demo', 'ka-dist-demo'), registryAssignment('registry-approver', 'ka-state-demo', 'ka-dist-other'),
      ...syntheticDistricts.map(d => registryAssignment('registry-approver', syntheticState, d))],
  };
  // Catalogue personas (illustrative roles): a statewide publisher per state, and a reviewer holding one jurisdiction-bound assignment per district.
  const cataloguePublisher: Account = {
    id: demoCataloguePublisher, personId: demoCataloguePublisher, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: [registryAssignment('catalogue-publisher', 'ka-state-demo'), registryAssignment('catalogue-publisher', syntheticState)],
  };
  const catalogueReviewer: Account = {
    id: demoCatalogueReviewer, personId: demoCatalogueReviewer, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: [registryAssignment('catalogue-reviewer', 'ka-state-demo', 'ka-dist-demo'), registryAssignment('catalogue-reviewer', 'ka-state-demo', 'ka-dist-other'),
      ...syntheticDistricts.map(d => registryAssignment('catalogue-reviewer', syntheticState, d))],
  };
  // Reprint approver (illustrative ticketing-supervisor role): a different person from the counter staff who request reprints.
  const ticketingSupervisor: Account = {
    id: demoTicketingSupervisor, personId: demoTicketingSupervisor, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: approvalPlaces.map(place => assignmentFor('ticketing-supervisor', place)),
  };
  // Counter personas for printing refusals: the same temple's cashier role at counter 02 (has a printer), 03 (no printer) and 99 (no such
  // counter). The synthetic roster's cashier works at counter 01; the demo roster's at counter-demo-01.
  const cashierAt = (base: Assignment | undefined, station: string, suffix: string): Assignment[] => base ? [{ ...base, id: base.id + '@' + suffix, station }] : [];
  const firstCashier = (syntheticRoster(env) ? buildRoster(now).superUser.assignments : demoAssignments(now)).find(a => a.role === 'cashier');
  const prefix = syntheticRoster(env) ? 'syn-counter-' : 'counter-demo-';
  const firstGate = (syntheticRoster(env) ? buildRoster(now).superUser.assignments : demoAssignments(now)).find(a => a.role === 'gate-verifier');
  const firstSupervisor = (syntheticRoster(env) ? buildRoster(now).superUser.assignments : demoAssignments(now)).find(a => a.role === 'ticketing-supervisor') ?? (syntheticRoster(env) ? undefined : assignmentFor('ticketing-supervisor', approvalPlaces[0]));
  const secondCounter: Account = {
    id: demoSecondCounter, personId: demoSecondCounter, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: [...cashierAt(firstCashier, prefix + '02', 'counter-02'), ...cashierAt(firstCashier, prefix + '03', 'counter-03'), ...cashierAt(firstCashier, prefix + '99', 'counter-99'),
      // Gate staff of the same temple at a second gate (gate device tests: a device enrolled at one gate is refused at another).
      ...cashierAt(firstGate, syntheticRoster(env) ? 'syn-gate-02' : 'gate-demo-02', 'gate-02'),
      // A ticketing supervisor whose assignment is bound to that second gate (gate exception tests: refused for another gate's exceptions).
      ...cashierAt(firstSupervisor, syntheticRoster(env) ? 'syn-gate-02' : 'gate-demo-02', 'gate-02')],
  };
  const moduleAdmin: Account = {
    id: demoModuleAdmin, personId: demoModuleAdmin, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: approvalPlaces.flatMap(place => Object.keys(moduleAdministrators).map(role => assignmentFor(role, place))),
  };
  // Refund approver (illustrative finance-approver role): a different person from the cashiers and accountants who request refunds.
  const financeApprover: Account = {
    id: demoFinanceApprover, personId: demoFinanceApprover, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: approvalPlaces.map(place => assignmentFor('finance-approver', place)),
  };
  const persona = (id: string, role: string): Account => ({ id, personId: id, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: approvalPlaces.map(place => assignmentFor(role, place)) });
  const accessAdmin = persona(demoAccessAdmin, 'access-administrator');
  const templeSponsor = persona(demoTempleSponsor, 'temple-sponsor');
  const grantApprover = persona(demoGrantApprover, 'grant-approver');
  for (const {institution,jurisdiction} of approvalPlaces) grantApprover.assignments.push(rosterAssignment('executive-officer',{institution,jurisdiction},now,true));
  const assetCustodian = persona(demoAssetCustodian, 'asset-custodian');
  const assetValuer = persona(demoAssetValuer, 'asset-valuer');
  const secondCustodian = persona(demoSecondCustodian, 'asset-custodian');
  const accommodationSupervisor = persona(demoAccommodationSupervisor, 'accommodation-supervisor');
  const maintenanceSupervisor = persona(demoMaintenanceSupervisor, 'maintenance-supervisor');
  const worksCertifier = persona(demoWorksCertifier, 'works-certifier');
  // Contracted workers: linked to a vendor, an active roster entry and the sponsoring temple; each assignment is bound to its contract's work.
  const contractor = (id: string, vendor: string, work: string): Account => ({ id, personId: id, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: approvalPlaces.map(place => ({ ...assignmentFor('works-contractor', place), workOrderId: work + '@' + place.institution.replace('syn-', ''),
      contract: { vendor, rosterRef: 'SYN-ROSTER-' + work.toUpperCase(), sponsorInstitution: place.institution, endsOn: new Date(now + 365 * 86_400_000), rosterActive: true, duties: ['repair and maintenance of temple assets'] } })) });
  const helpdesk = persona(demoHelpdesk, 'helpdesk-operator');
  const secondHelpdesk = persona(demoSecondHelpdesk, 'helpdesk-operator');
  const grievanceOfficer = persona(demoGrievanceOfficer, 'grievance-officer');
  const secondGrievanceOfficer = persona(demoSecondGrievanceOfficer, 'grievance-officer');
  const firstContractor = contractor(demoContractor, 'Synthetic Cooling Services', 'syn-wo-cooling');
  const secondContractor = contractor(demoSecondContractor, 'Synthetic Civil Works', 'syn-wo-civil');
  const priest = persona(demoPriest, 'ritual-worker');
  const secondPriest = persona(demoSecondPriest, 'ritual-worker');
  // Phase 10: these four people hold the earlier generic seat (module-supervisor, housekeeper) AND the new cleaning seat, so other modules' fixtures keep working.
  const both = (id: string, older: string, newer: string) => { const a = persona(id, older); a.assignments.push(...approvalPlaces.map(place => assignmentFor(newer, place))); return a; };
  const sanitationSupervisor = both(demoSanitationSupervisor, 'module-supervisor', 'sanitation-supervisor');
  const sanitationInspector = both(demoSanitationInspector, 'module-supervisor', 'sanitation-supervisor');
  const cleaner = both(demoCleaner, 'housekeeper', 'cleaning-attendant');
  const secondCleaner = both(demoSecondCleaner, 'housekeeper', 'cleaning-attendant');
  const festivalControl = persona(demoFestivalControl, 'module-supervisor');
  const institutionSupervisor = persona(demoInstitutionSupervisor, 'module-supervisor');
  const marshal = persona(demoMarshal, 'crowd-worker');
  const secondMarshal = persona(demoSecondMarshal, 'crowd-worker');
  const volunteer = persona(demoVolunteer, 'volunteer');
  const secondVolunteer = persona(demoSecondVolunteer, 'volunteer');
  // Amenity counters: a cashier assignment bound to an amenity station (ticket.issue is station-bound), one per temple and station.
  const attendant = (id: string, stations: string[]): Account => ({ id, personId: id, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: approvalPlaces.flatMap(place => stations.map((station, i) => { const a = assignmentFor('cashier', place); return { ...a, id: a.id + (i ? '@' + station.replace('syn-', '') : ''), station }; })) });
  const amenityAccounts: Account[] = [attendant(demoAmenityAttendant, [amenityStations.counter, amenityStations.second]), attendant(demoSecondAttendant, [amenityStations.counter]),
    attendant(demoParkingAttendant, [amenityStations.parking]), persona(demoAmenitySupervisor, 'module-supervisor'), persona(demoBarber, 'ritual-worker'), persona(demoSecondBarber, 'ritual-worker')];
  // Contract crew (SN-13): a works-contractor assignment bound to its engagement code (the work order), linked to its vendor and an active roster entry.
  const crewMember = (id: string, vendor: string, code: string): Account => ({ id, personId: id, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: approvalPlaces.map(place => ({ ...assignmentFor('works-contractor', place), workOrderId: code,
      contract: { vendor, rosterRef: 'SYN-ROSTER-' + code, sponsorInstitution: place.institution, endsOn: new Date(now + 365 * 86_400_000), rosterActive: true, duties: ['cleaning rounds under the engagement'] } })) });
  const crewOne = crewMember(demoCrewOne, crewVendorRef, crewEngagementCode);
  const crewTwo = crewMember(demoCrewTwo, crewVendorRef, crewEngagementCode);
  const crewOutsider = crewMember(demoCrewOutsider, outsiderVendorRef, outsiderEngagementCode);
  const sanitationAccountant = persona(demoSanitationAccountant, 'accountant');
  const ministryPersona = (id: string, role: string, perDistrict: boolean): Account => ({ id, personId: id, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: perDistrict ? syntheticDistricts.map(d => registryAssignment(role, syntheticState, d)) : [registryAssignment(role, syntheticState)] });
  const governanceAccounts: Account[] = [ministryPersona(demoGovSecretariat, 'department-secretariat', false), ministryPersona(demoGovReviewer, 'jurisdiction-reviewer', true),
    ministryPersona(demoGovSecondReviewer, 'jurisdiction-reviewer', true), ministryPersona(demoGovCommissioner, 'hrice-commissioner', false), ministryPersona(demoGovSanctioner, 'sanctioner', true),
    ...demoGovParishat.map(id => ministryPersona(id, 'state-parishat-member', false)),
    persona(demoCommitteeChair, 'committee-chair'), ...demoCommitteeMembers.map(id => persona(id, 'committee-member')), persona(demoTrustee, 'trustee'), ministryPersona(demoGovInspector, 'inspector', true), persona(demoGovAuditor, 'auditor'), persona(demoGovSecondAuditor, 'auditor'),
    ministryPersona(demoOvDeputy, 'deputy-commissioner', true), ministryPersona(demoOvSecondDeputy, 'deputy-commissioner', true), ministryPersona(demoOvAssistant, 'assistant-commissioner', true),
    ministryPersona(demoOvAuditor, 'ministry-auditor', true), ministryPersona(demoOvStateReader, 'state-oversight-reader', false), ministryPersona(demoOvSecondInspector, 'inspector', true)];
  // Module 16 personas: the officer and the accountant hold temple-wide roles; panel members, sanctioners and vendor staff hold one assignment per tender code.
  const perCode = (role: string, tweak: (a: Assignment, code: string) => Assignment): Assignment[] => approvalPlaces.flatMap(place => ((env.MYPRAYER_DEMO_MANY_TENDERS ?? process.env.MYPRAYER_DEMO_MANY_TENDERS) === '1' ? manyTenderCodes : tenderCodes).map(code => {
    const base = assignmentFor(role, place);
    return tweak({ ...base, id: base.id + ':' + code }, code);
  }));
  const tenderAccount = (id: string, assignments: Assignment[]): Account => ({ id, personId: id, enabled: true, synthetic: true, enrollment: 'demo-enrollment', assignments });
  const tenderAccounts: Account[] = [persona(demoTenderOfficer, 'procurement-officer'), persona(demoTenderAccountant, 'accountant'),
    ...demoTenderPanel.map(id => tenderAccount(id, perCode('evaluation-panel-member', (a, code) => ({ ...a, caseId: code })))),
    ...demoTenderSanctioners.map((id, i) => tenderAccount(id, perCode('procurement-sanctioner', (a, code) => ({ ...a, caseId: code,
      authority: (a.authority ?? []).map(x => ({ ...x, maximumAmountMinor: i < 2 ? 100_000_000_000 : 1_000_000 })) })))),
    ...demoTenderVendorStaff.map((id, i) => tenderAccount(id, perCode('works-contractor', (a, code) => ({ ...a, workOrderId: code,
      contract: { vendor: tenderVendorRefs[i]!, rosterRef: 'SYN-ROSTER-' + tenderVendorRefs[i], sponsorInstitution: a.institution, endsOn: new Date(now + 365 * 86_400_000), rosterActive: true, duties: ['works under the contract'] } }))))];
  const visitingPriest: Account = { id: demoVisitingPriest, personId: demoVisitingPriest, enabled: true, synthetic: true, enrollment: 'demo-enrollment',
    assignments: [{ ...assignmentFor('ritual-worker', approvalPlaces[0]), validUntil: new Date(clock().getTime() + 3 * 86_400_000) }] };
  const accounts = new Map([[institutionSupervisor.id, institutionSupervisor], [accessAdmin.id, accessAdmin], [templeSponsor.id, templeSponsor], [grantApprover.id, grantApprover], [assetCustodian.id, assetCustodian], [assetValuer.id, assetValuer], [secondCustodian.id, secondCustodian], [accommodationSupervisor.id, accommodationSupervisor], [maintenanceSupervisor.id, maintenanceSupervisor], [worksCertifier.id, worksCertifier], [firstContractor.id, firstContractor], [secondContractor.id, secondContractor], [helpdesk.id, helpdesk], [secondHelpdesk.id, secondHelpdesk], [grievanceOfficer.id, grievanceOfficer], [secondGrievanceOfficer.id, secondGrievanceOfficer], [priest.id, priest], [secondPriest.id, secondPriest], [visitingPriest.id, visitingPriest], [sanitationSupervisor.id, sanitationSupervisor], [sanitationInspector.id, sanitationInspector], [cleaner.id, cleaner], [secondCleaner.id, secondCleaner], [festivalControl.id, festivalControl], [marshal.id, marshal], [secondMarshal.id, secondMarshal], [volunteer.id, volunteer], [secondVolunteer.id, secondVolunteer], [crewOne.id, crewOne], [crewTwo.id, crewTwo], [crewOutsider.id, crewOutsider], [sanitationAccountant.id, sanitationAccountant], [account.id, account], [approver.id, approver], [ticketingSupervisor.id, ticketingSupervisor], [moduleAdmin.id, moduleAdmin], [secondCounter.id, secondCounter], [financeApprover.id, financeApprover], [registryOperator.id, registryOperator], [registryApprover.id, registryApprover],
    [cataloguePublisher.id, cataloguePublisher], [catalogueReviewer.id, catalogueReviewer], ...governanceAccounts.map(a => [a.id, a] as [string, Account]), ...amenityAccounts.map(a => [a.id, a] as [string, Account]), ...tenderAccounts.map(a => [a.id, a] as [string, Account])]);
  const deviceFixture = syntheticRoster(env) ? syntheticDevices(buildRoster(now).temples.map(t => t.institution).concat(temples.map(t => t.institution)))
    : syntheticDevices(demoTemples.map(t => t.institution), 'counter-demo-', 'printer-demo-');
  const oversightTemples: TempleSummary[] = syntheticRoster(env) ? buildRoster(now).temples as TempleSummary[] : demoTemples;
  const extraLogins = [demoInstitutionSupervisor, demoApprover, demoRegistryOperator, demoRegistryApprover, demoCataloguePublisher, demoCatalogueReviewer, demoTicketingSupervisor, demoModuleAdmin, demoSecondCounter, demoFinanceApprover, demoAccessAdmin, demoTempleSponsor, demoGrantApprover, demoAssetCustodian, demoAssetValuer, demoSecondCustodian, demoAccommodationSupervisor, demoMaintenanceSupervisor, demoWorksCertifier, demoContractor, demoSecondContractor, demoHelpdesk, demoSecondHelpdesk, demoGrievanceOfficer, demoSecondGrievanceOfficer, demoPriest, demoSecondPriest, demoVisitingPriest, demoSanitationSupervisor, demoSanitationInspector, demoCleaner, demoSecondCleaner, demoFestivalControl, demoMarshal, demoSecondMarshal, demoVolunteer, demoSecondVolunteer, demoCrewOne, demoCrewTwo, demoCrewOutsider, demoSanitationAccountant, ...governanceLogins, ...amenityLogins, ...tenderLogins];
  return { account, accounts, extraLogins, deviceFixture, oversightTemples };
}

export async function createDemo(env: Record<string, string | undefined>, origin: string, clock = () => new Date()) {
  requireLocal(env);
  const password = env.DEMO_PASSWORD ?? demoDefaultPassword;
  const { account, accounts, deviceFixture } = demoPersonas(env, clock);
  const attempts = new Map<string, Attempt>(); const used = new Set<string>(); const sessions = new Map<string, Session>(); const audit: Audit[] = [];
  const rosterRequests = new Map<string, RosterRequest>();
  const store: Store = {
    async putRequest(r) {
      const existing = [...rosterRequests.values()].find(x => x.key === r.key);
      if (existing) return structuredClone(existing);
      rosterRequests.set(r.id, structuredClone(r));
      return r;
    },
    async request(id) { return structuredClone(rosterRequests.get(id) ?? null); },
    async moveRequest(id, from, patch) {
      const r = rosterRequests.get(id);
      if (!r || !from.includes(r.state)) return null;
      const next = { ...r, ...patch };
      rosterRequests.set(id, next);
      return structuredClone(next);
    },
    async holders(permission) {
      return [...accounts.values()].filter(a => a.enabled && a.assignments.some(x => x.permissions.includes(permission))).slice(0, 500);
    },
    async requestsAt(institution) {
      return [...rosterRequests.values()].filter(r => r.institution === institution)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 200);
    },
    async staffAt(institution) {
      return [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)).slice(0, 500);
    },
    async createAccount(account) {
      if (accounts.has(account.id) || [...accounts.values()].some(a => a.personId === account.personId || (a.staffLogin ?? a.id) === account.staffLogin)) return false;
      accounts.set(account.id, structuredClone(account));
      return true;
    },
    async setEnrollment(accountId, enrollment) { const a = accounts.get(accountId); if (!a || a.enrollment) return false; a.enrollment = enrollment; return true; },
    async replaceEnrollment(accountId, enrollment) { const a = accounts.get(accountId); if (!a) return false; a.enrollment = enrollment; return true; },
    async recruitsAt(institution) { return [...accounts.values()].filter(a => a.homeInstitution === institution).slice(0, 200); },
    async firstHires(jurisdiction) { return [...rosterRequests.values()].filter(r => r.ministryReview && r.eoApprovedBy && r.jurisdiction === jurisdiction).map(r => structuredClone(r)); },
    account: async id => accounts.get(id) ?? null,
    async newAttempt(attempt) { if ([...attempts.values()].some(item => item.primaryReceipt === attempt.primaryReceipt)) return false; attempts.set(attempt.key, attempt); return true; },
    async consumeAttempt(key, now) { const value = attempts.get(key); if (!value || value.expiresAt <= now || used.has(key)) return null; used.add(key); return value; },
    async newSession(session) { sessions.set(session.key, session); },
    async session(key, now) { const value = sessions.get(key); return value && value.expiresAt > now ? value : null; },
    async rotateSession(key, session, now) { if (!await this.session(key, now) || !sessions.delete(key)) return false; sessions.set(session.key, session); return true; },
    async deleteSession(key) { sessions.delete(key); },
    async touchSession(key, at) { const v = sessions.get(key); if (v) v.lastSeen = at; },
    async expireSession(key) { return sessions.delete(key); },
    async markVerified(key, purpose, at) { const v = sessions.get(key); if (!v) return false; sessions.set(key, { ...v, verified: { purpose, at } }); return true; },
    // Identity & Access lifecycle (acting assignments): in memory, the same contract as the Mongo store.
    async addAssignment(accountId, assignment) { const x = accounts.get(accountId); if (!x) return false; if (!x.assignments.some(h => h.id === assignment.id)) x.assignments.push(assignment); return true; },
    async revokeAssignment(accountId, assignmentId) { const h = accounts.get(accountId)?.assignments.find(y => y.id === assignmentId); if (!h) return false; h.revoked = true; return true; },
    async endSessions(accountId) { for (const [key, v] of [...sessions]) if (v.accountId === accountId) sessions.delete(key); return true; },
    async audit(event) { audit.push(event); },
  };
  const passwordHash = await hashStaffPassword(password);
  const approver = accounts.get(demoApprover)!;
  const credential = { accountId: account.id, login: demoLogin, passwordHash, demoOtpPhone: demoPhone };
  const approverCredential = { accountId: approver.id, login: demoApprover, passwordHash };
  const otps = new Map<string, { id: string; accountId: string; digest: string; expiresAt: Date }>(); const limits = new Map<string, number>();
  let directory: TempleSummary[] | undefined;
  // A development snapshot can replace the stock demo roster before this server listens.
  function useDirectory(people: Account[], places: TempleSummary[]) {
    if (server.listening || sessions.size || directory) throw Error('Demo has already started');
    directory = places;
    accounts.clear();
    for (const user of people) accounts.set(user.id,user);
  }
  // Logins added through "Add a staff member" (development memory only).
  const added = new Map<string, { accountId: string; login: string; passwordHash: string }>();
  const credentials: CredentialStore = {
    async create(credential) { if (added.has(credential.login) || await credentials.find('login', credential.login)) return false; added.set(credential.login, credential as { accountId: string; login: string; passwordHash: string }); return true; },
    async find(field, value) {
      if (field === 'login' && added.has(value)) return added.get(value)!;
      if (directory) {
        const a = accounts.get(value);
        // People added through "Add a staff member" sign in with their own temporary password (the added map above), never the shared one.
        return field === 'login' && a?.synthetic && !a.homeInstitution && a.staffLogin === value ? { accountId:a.id,login:value,passwordHash } : null;
      }
      if (field === 'login' && value === demoApprover) return approverCredential;
      if (field === 'login' && [demoInstitutionSupervisor, demoRegistryOperator, demoRegistryApprover, demoCataloguePublisher, demoCatalogueReviewer, demoTicketingSupervisor, demoModuleAdmin, demoSecondCounter, demoFinanceApprover, demoAccessAdmin, demoTempleSponsor, demoGrantApprover, demoAssetCustodian, demoAssetValuer, demoSecondCustodian, demoAccommodationSupervisor, demoMaintenanceSupervisor, demoWorksCertifier, demoContractor, demoSecondContractor, demoHelpdesk, demoSecondHelpdesk, demoGrievanceOfficer, demoSecondGrievanceOfficer, demoPriest, demoSecondPriest, demoVisitingPriest, demoSanitationSupervisor, demoSanitationInspector, demoCleaner, demoSecondCleaner, demoFestivalControl, demoMarshal, demoSecondMarshal, demoVolunteer, demoSecondVolunteer, demoCrewOne, demoCrewTwo, demoCrewOutsider, demoSanitationAccountant, ...governanceLogins, ...amenityLogins, ...tenderLogins].includes(value)) return { accountId: value, login: value, passwordHash };
      return (field === 'login' ? credential.login : credential.demoOtpPhone) === value ? credential : null;
    },
    async limit(key, now, maximum) { const slot = key + ':' + Math.floor(now.getTime() / 60000); const count = (limits.get(slot) ?? 0) + 1; limits.set(slot, count); return count <= maximum; },
    async issue(otp) { otps.set(otp.id, otp); },
    async consume(id, digest, now) { const otp = otps.get(id); if (!otp || otp.digest !== digest || otp.expiresAt <= now) return null; otps.delete(id); return otp; },
  };
  const oversight: OversightStore = {
    async list(assignment) { const filter = oversightFilter(assignment); if (!filter) return []; return (directory ?? (syntheticRoster(env) ? buildRoster().temples as TempleSummary[] : demoTemples)).filter(t => Object.entries(filter).every(([k, v]) => t[k as keyof TempleSummary] === v)); },
  };
  // Controlled fixture: accepts a well-formed pair of camera JPEGs. It exists only in this launcher. Opt-in alternative for browser checks of
  // the verified and denied paths with a synthetic camera: MYPRAYER_DEMO_CAMERA=synthetic-content judges the frames' content (dev/fund-demo.ts).
  // Staff photos uploaded in Users & Roles (PH-1) stay in memory here; the demo camera accepts them like any other reference.
  const staffPhotos = memoryStaffPhotos();
  const providers = localPhoto(new URL(origin), '/nonexistent', env.MYPRAYER_DEMO_CAMERA === 'synthetic-content' ? syntheticCameraVerifier : async () => true, { photos: staffPhotos });
  const evidence = memoryEvidence(); const mart = memoryMart();
  const access = makeAccess(store, providers, true, clock, evidence, {
    // OM-1: the demo's personas stand for several people each (one seat per counter, case or role), so by default each acts as the one seat
    // it signs in with. MYPRAYER_JOIN_SEATS=1 joins them like real staff (the laptop stack, dev/local-stack.ts, always does).
    joinSeats: env.MYPRAYER_JOIN_SEATS === '1',
    fullAuth: true, devShortcut: true, staffPhotos, ...(env.MYPRAYER_IDLE_SECONDS ? { idleSeconds: Number(env.MYPRAYER_IDLE_SECONDS), touchSeconds: 1 } : {}),
  });
  const registryStore = memoryRegistry(evidence, fixtureTemples(clock().toISOString()), accounts);
  const registry = makeRegistry(registryStore, access, clock);
  const moduleOpen = (institution: string, kind: string) => !ticketingRefusal(registryStore.temples.get(institution) ?? null, kind);
  const ticketingStore = memoryTicketing(evidence, moduleOpen, registryStore.serial);
  const ticketing = makeTicketing(ticketingStore, access, registry, clock);
  const offeringStore = memoryOfferings(evidence, ticketingStore.items, registryStore.serial, moduleOpen);
  const offerings = makeOfferings(offeringStore, ticketingStore, registryStore, access, clock);
  const moduleActive = (institution: string, kind: string) => {
    const temple = registryStore.temples.get(institution);
    return temple?.ticketing.state === 'active' && !ticketingRefusal(temple, kind);
  };
  const slotStore = memorySlots(evidence, registryStore.serial, { writable: moduleOpen, active: moduleActive,
    published: id => offeringStore.definitionsById.get(id)?.status === 'published' });
  const holdSeconds = env.MYPRAYER_HOLD_SECONDS ? Number(env.MYPRAYER_HOLD_SECONDS) : undefined;
  const devices = memoryDevices(deviceFixture.counters, deviceFixture.printers, evidence);
  const slots = makeSlots(slotStore, ticketingStore, registryStore, offeringStore, access, { devices, clock, holdSeconds });
  // Synthetic payment only: a local simulator with per-process secrets. No real payment provider is reachable from the demo.
  const bookingSecrets = { qrSecret: randomBytes(32).toString('hex'), paymentSecret: randomBytes(32).toString('hex') };
  const bookingStore = memoryBookings(evidence, registryStore.serial, { holds: slotStore.holdsById, slots: slotStore.slotsById, temples: registryStore.temples,
    published: id => offeringStore.definitionsById.get(id)?.status === 'published', clock });
  // M11-01: the seva counter records SMS consent through the hospitality devotee-notice service (built below; called only at order time).
  const bookings = makeBookings(bookingStore, slotStore, registryStore, access, { devices, clock, ...bookingSecrets, simulator: true, notices: { recordConsentNow: c => hospitality.notices.recordConsentNow(c) },
    tills: { cashTill: (institution, counter, personId, at) => hospitality.tills.cashTill(institution, counter, personId, at) } });
  const printStore = memoryPrinting(evidence, registryStore.serial, { receipts: bookingStore.receiptsById, clock });
  // Synthetic counters and printers (counter 01 and 02 with a printer each, 03 without) and the local test printer: no device is reached.
  const testPrinter = localTestPrinter({ spool: env.MYPRAYER_TEST_PRINTER_SPOOL });
  // ESC/POS printers are reached through enrolled print agents (the reference agent and the thermal printer simulator, locally).
  const printAgentStore = memoryPrintAgents(evidence);
  const printAgents = makePrintAgents(printAgentStore, devices, access, { clock, timings: env.MYPRAYER_AGENT_TIMINGS ? JSON.parse(env.MYPRAYER_AGENT_TIMINGS) : undefined });
  // Receipt images: in-process private object store for the isolated demo (the local stack and production use S3-compatible storage).
  const imageObjects = memoryObjectStore();
  // M06-02: guest document pictures go to the local S3-compatible store when MYPRAYER_GUEST_DOC_STORE=s3 (dev/local-s3.sh), else in-process.
  const guestS3 = env.MYPRAYER_GUEST_DOC_STORE === 's3' ? s3ConfigFromEnv(env as NodeJS.ProcessEnv, true) : undefined;
  if (env.MYPRAYER_GUEST_DOC_STORE === 's3' && !guestS3) throw new Error('MYPRAYER_GUEST_DOC_STORE=s3 needs MYPRAYER_OBJECT_STORE_* (dev/local-s3.sh)');
  const guestDocObjects = guestS3 ? s3ObjectStore(guestS3) : imageObjects;
  // M04-01: the ticket template comes from the hospitality services, built later (late-bound link).
  const templateLink: { active?: (institution: string, kind: 'ticket') => Promise<{ header: string[]; footer: string[]; label: string } | null> } = {};
  const printing = makePrinting(printStore, registryStore, access, devices, routingAdapter({ 'local-test': testPrinter, 'escpos-agent': printAgents.adapter }), { clock, qrSecret: bookingSecrets.qrSecret, testPrinter, images: imageObjects, templates: templateLink });
  // Gate redemption over the same tickets.
  const admissionStore = memoryAdmission(evidence, registryStore.serial, { tickets: printStore.ticketsById, clock });
  // Versioned refund and gate-exception policies (pilot defaults until a temple approves its own version).
  const policyStore = memoryPolicies(evidence);
  const policies = makePolicies(policyStore, access, { clock, registry: registryStore });
  const admission = makeAdmission(admissionStore, registryStore, access, { clock, qrSecret: bookingSecrets.qrSecret, policies });
  // Refunds through a local synthetic refund provider (no money moves) and settlement over the same ledger.
  const refundStore = memoryRefunds(evidence, registryStore.serial, { orders: bookingStore.orders, receipts: bookingStore.receiptsById, events: bookingStore.events,
    ledger: bookingStore.ledger, bookings: bookingStore.bookingsById, tickets: printStore.ticketsById, slots: slotStore.slotsById, clock });
  const refundProvider = localRefundProvider();
  // Shared UPI layer (defined below, once both payment cores exist): refunds of UPI-paid orders go back through the temple's gateway.
  let upi: UpiPayments | undefined;
  const viaUpi = (fallback: RefundProvider): RefundProvider => ({ refund: r => upi ? upi.refundProvider(fallback).refund(r) : fallback.refund(r) });
  const refunds = Object.assign(makeRefunds(refundStore, access, viaUpi(refundProvider), { clock, policies, registry: registryStore }), { scriptProvider: (outcome: string) => refundProvider.script(outcome as never) });
  // Local reporting mart (same contract as the ClickHouse sink: idempotent by event_id). Delivery is driven explicitly in the demo.
  const reporting = {
    rows: async () => [...mart.rows.values()],
    dev: {
      async forward(failNext = 0) {
        mart.failNext = failNext;
        let sent = 0, error: string | undefined;
        for (let round = 0; round < 1000; round++) {
          const result = await forwardOutbox(evidence, mart, 50);
          sent += result.sent; error = result.error ?? error;
          if (!result.sent && !result.failed) break;
          if (result.failed) break;   // interrupted: leave the rest pending, as a stopped forwarder would
        }
        return { sent, pending: (await evidence.pending(1_000_000)).length, ...(error ? { error } : {}) };
      },
      async replay() { for (const item of evidence.outbox) item.status = 'pending'; return evidence.outbox.length; },
    },
  };
  // Staff stationed at each counter, read from the staff assignments (the demo's in-memory accounts).
  const staffAt = async (institution: string) => [...accounts.values()].flatMap(a => a.assignments
    .filter(x => x.institution === institution && x.station && !x.revoked && (!x.validUntil || x.validUntil > clock()))
    .map(x => ({ personId: a.personId, role: x.role, station: x.station! })));
  const deviceAdmin = makeDeviceAdmin(devices, access, { catalogue: ticketingStore, clock, staffAt, printerWaiting: async (institution: string, printer: string) => (await printAgentStore.queue(institution, printer)).filter(j => j.status === 'queued' || j.status === 'leased' || j.status === 'dispatching').length, inUse: counterInUse({ holds: i => slotStore.holds(i), staffAt,
    // Late-bound: the hospitality store is built below (before any request).
    tills: (institution, counter) => hospitalityStore.find('counterTills', { institution, counter, open: true }) }) });
  // Outbox forwarder over the local mart (same contract as ClickHouse). Not started automatically: the demo drives delivery explicitly
  // (lineage walkthrough); set MYPRAYER_DEMO_FORWARDER=on to run it on a schedule. Its status is served to loopback callers.
  const forwarderState = memoryForwarderState();
  const forwarder = makeForwarder({ source: evidence, sink: mart, store: forwarderState, clock });
  if (env.MYPRAYER_DEMO_FORWARDER === 'on') forwarder.start(2000);
  const gateDeviceStore = memoryGateDevices(evidence);
  const gateDevices = makeGateDevices(gateDeviceStore, access, admission, { clock, registry: registryStore });
  // Fund collection (donations, reconciliation, hundi) over the same evidence log and write queue; policy fixtures per synthetic temple.
  const fundStore = routedFunds(memoryFunds(evidence, registryStore.serial, clock),async institution=>[...accounts.values()].filter(a=>a.assignments.some(x=>x.institution===institution)));
  const fundOptions = { clock, registry: registryStore, policies: fundPolicyFixtures };
  // Alerts are delivered locally: kept here (tests read them) and printed as JSON lines when MYPRAYER_DEMO_ALERT_LOG=stdout.
  const fundAlertLog: Record<string, unknown>[] = [];
  const alertLog = (line: Record<string, unknown>) => { fundAlertLog.push(line); if (env.MYPRAYER_DEMO_ALERT_LOG === 'stdout') console.log(JSON.stringify(line)); };
  // One local accounts sandbox receives the hospitality, amenity, institutional and fund journals (SH-02).
  const fundSandbox = localAccountsSandbox();
  const funds = { donations: makeFunds(fundStore, access, fundOptions), hundi: makeHundi(fundStore, access, fundOptions),
    corrections: makeFundCorrections(fundStore, access, fundOptions), images: makeFundImages(fundStore, access, { ...fundOptions, images: imageObjects }),
    certificates: makeFundCertificates(fundStore, access, fundOptions), valuables: makeFundValuables(fundStore, access, fundOptions),
    alerts: makeFundAlerts(fundStore, access, { ...fundOptions, alertLog }), books: makeFundBooks(fundStore, access, { ...fundOptions, destination: fundSandbox }), heads: makeFundHeads(fundStore, access, fundOptions), online: makeFundOnline(fundStore, access, fundOptions), schedule: makeHundiSchedule(fundStore, access, fundOptions),
    demoSeedHint: true, devAlertSweep: true };
  // Opt-in seeded demo (never in tests): temple A activated through the real two-person Ministry decision, with sample records.
  if (demoFundSeedAllowed(env)) {
    const a = registryStore.temples.get('syn-temple-a');
    if (a) await seedFunds(fundStore, fundOptions, a, { operator: demoRegistryOperator, approver: demoRegistryApprover, counter: demoPerson, hundi: demoPerson });
  }
  // Accommodation and food/prasada over the same evidence log and write queue (pilot-default policy; modules off until the Ministry activates them).
  const hospitalityStore = memoryHospitality(evidence, registryStore.serial, clock);
  // Online payments use the local test provider only (per-process secret, simulator, a separate local refund provider: no money moves);
  // accounts go to the local sandbox destination; guest IDs use the synthetic fixture policy with a throwaway sealing key.
  const hospitalityRefunds = localRefundProvider();
  const accountsSandbox = fundSandbox;
  const hospitalityPaymentSecret = randomBytes(32).toString('hex');
  // One local SMS provider behind the shared notification outbox (modules 11 and 12), and a local payout provider for contractor invoices.
  const smsProvider = localSmsProvider(clock), payoutProvider = localPayoutProvider(clock);
  const ritualDelivery = smsProvider;
  // Per-process key for grievance access codes and amenity check codes (shared with the opt-in amenities seed).
  const processKey = randomBytes(32);
  const hospitality = makeHospitalityServices(hospitalityStore, access, { clock, registry: registryStore, onlinePayments: true, paymentSecret: hospitalityPaymentSecret,
    refunds: viaUpi(hospitalityRefunds), simulator: true, destination: accountsSandbox, guestIdKey: randomBytes(32), syntheticIdPolicy: true, devices,
    adapter: routingAdapter({ 'local-test': testPrinter, 'escpos-agent': printAgents.adapter }), printVerification: (session, station) => access.requirePrintVerification(session, station), evidenceLog: evidence,
    // Module 8: asset evidence photos in the in-process private object store; custodian and assignee choices from the demo's accounts.
    images: imageObjects, guestDocs: guestDocObjects, workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)),
    // Module 10: per-process key for the private access codes (codes from an earlier run do not verify after a restart).
    grievanceKey: processKey,
    // M04-02: ticket-counter tills read the counter_till policy and the ticket settlement ledger.
    tillPolicies: policies, ticketLedger: (institution, from, to) => refundStore.ledger(institution, from, to),
    // Module 11: the ritual calendar reads the temple's seva catalogue (read only).
    catalogue: { item: id => ticketingStore.item(id), list: scope => ticketingStore.list(scope), definition: id => offeringStore.definition(id), revisions: it => ticketingStore.revisions(it) },
    // Module 11: cancellations close seva slots and request refunds through the refund workflow (local synthetic refund provider only);
    // SMS-channel notifications go to the local test delivery (nothing leaves the process).
    ritualBookings: makeRitualBookingLink({ slots: slotStore, bookings: bookingStore, refunds, refundStore, clock }), ritualDelivery,
    tenderPortal: simulatedPortal(),
    // Pre-GCP batch 6: public and assisted ticket booking over the same slot inventory, orders and receipts (synthetic payments only).
    catalogueWrite: ticketingStore,
    upiCollect: () => upiCollect,
    giving: { funds: id => funds.online.openFunds(id), moduleActive: async id => (await funds.donations.module(id)).state === 'active',
      issue: (input, evidence) => funds.donations.issueSystemDonation(input, evidence) },
    tickets: { slots: slotStore, expireDue: filter => slots.expireDue(filter), items: ticketingStore, definition: id => offeringStore.definition(id), bookings, bookingStore, refunds, upi: () => upi },
    heritageFunds: fundStore, heritageInsurer: localInsurerSimulator(clock), sanitationPayout: payoutProvider, sanitationSimulators: { sms: smsProvider, payout: payoutProvider },
    mart: { rows: async () => [...mart.rows.values()] } });
  templateLink.active = (institution, kind) => hospitality.receiptTemplates.active(institution, kind);
  // Opt-in asset register seed (never in tests): two synthetic temples with registered assets, custody, a verification and open work orders.
  if (demoAssetsSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedAssets(hospitalityStore, { clock, registry: registryStore, images: imageObjects, workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) }, pair as { id: string; stateScope: string; jurisdiction: string }[],
      { clerk: demoAssetCustodian, custodian: demoPerson, verifier: demoSecondCustodian, reporter: demoPerson, supervisor: demoMaintenanceSupervisor });
  }
  // Opt-in property and lease seed (never in tests): temples A and B with property, approved leases, demands and part-paid and overdue rent.
  if (demoEstateSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedEstate(hospitalityStore, { clock, registry: registryStore }, pair as { id: string; stateScope: string; jurisdiction: string }[],
      { clerk: demoAssetCustodian, approver: demoApprover, accountant: demoPerson });
  }
  // Opt-in devotee grievance seed (never in tests): module active at temples A and B, cases in Kannada and English, one overdue and escalated.
  let grievanceSeed: { temple: string; reference: string; id: string }[] = [];
  if (demoGrievancesSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    grievanceSeed = await seedGrievances(hospitalityStore, { clock, registry: registryStore, workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, helpdesk: demoHelpdesk, officer: demoGrievanceOfficer });
  }
  // Opt-in ritual calendar seed (never in tests): a synthetic seva catalogue fixture for temples A and B, rituals performed, overdue and
  // cancelled yesterday, a blackout day ahead skipped by a daily recurrence, weekly rituals and assigned priests.
  if (demoRitualsSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedRituals(hospitalityStore, { clock, registry: registryStore, workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)),
      catalogue: { item: id => ticketingStore.item(id), list: scope => ticketingStore.list(scope), definition: id => offeringStore.definition(id), revisions: it => ticketingStore.revisions(it) } },
      ticketingStore.items, pair as { id: string; stateScope: string; jurisdiction: string }[], { lead: demoPerson, officer: demoPerson, priest: demoPriest, secondPriest: demoSecondPriest,
        operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, reviewer: demoCatalogueReviewer, grantApprover: demoGrantApprover });
  }
  // Opt-in cleanliness and sanitation seed (never in tests): areas, approved checklists, rooms and an asset at A, rounds passed, failed with
  // cleaning and repair actions, a critical failure holding rooms, a missed round, a full correction and reinspection at B; then escalation.
  if (demoSanitationSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedSanitation(hospitalityStore, { clock, registry: registryStore, images: imageObjects, evidenceLog: evidence, ritualDelivery, sanitationPayout: payoutProvider,
      workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, officer: demoPerson,
        checklistApprover: demoApprover, supervisor: demoSanitationSupervisor, inspector: demoSanitationInspector, cleaner: demoCleaner, secondCleaner: demoSecondCleaner,
        clerk: demoAssetCustodian, maintenance: demoMaintenanceSupervisor, crew: demoCrewOne, crewCode: crewEngagementCode, crewVendor: crewVendorRef, accountant: demoSanitationAccountant, financeApprover: demoFinanceApprover });
  }
  // Opt-in pre-GCP batch 8 seed (never in tests; needs the ritual seed): RX and SX synthetic fixtures, a partial-day window, a priest rate,
  // a seva material profile and a linked endowment at A.
  if (demoBatch8SeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    const b8 = await seedBatch8(hospitalityStore, { clock, registry: registryStore, evidenceLog: evidence,
      workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)),
      catalogue: { item: id => ticketingStore.item(id), list: scope => ticketingStore.list(scope), definition: id => offeringStore.definition(id), revisions: it => ticketingStore.revisions(it) } },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, officer: demoPerson, lead: demoPerson, financeApprover: demoFinanceApprover });
    console.log('Batch 8 seed (synthetic): ' + JSON.stringify(b8) + '. Pages: /temple/ritual-operations, /temple/sanitation-locations, /ministry/ritual-operations, /ministry/sanitation-locations.');
  }
  // Opt-in Staff & Governance seed (never in tests): committee by government order, resolution, court order, findings, staffing and budgets at A and B.
  if (demoGovernanceSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedGovernance(hospitalityStore, { clock, registry: registryStore, evidenceLog: evidence, ritualDelivery,
      workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, officer: demoPerson, admin: demoApprover, grant: demoGrantApprover,
        supervisor: demoSanitationSupervisor, accountant: demoSanitationAccountant, staff: demoCleaner, crew: demoCrewOne, secretariat: demoGovSecretariat, reviewer: demoGovReviewer, commissioner: demoGovCommissioner,
        parishat: demoGovParishat, chair: demoCommitteeChair, members: demoCommitteeMembers, trustee: demoTrustee, inspector: demoGovInspector, auditor: demoGovAuditor, secondAuditor: demoGovSecondAuditor });
  }
  // Opt-in government oversight seed (never in tests): module active at A and B, OV-1 … OV-10 as synthetic fixtures, overdue rent flags with ages, a response
  // with remediation, escalations, and an export awaiting approval.
  if (demoOversightSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedOversight(hospitalityStore, { clock, registry: registryStore, ritualDelivery, evidenceLog: evidence,
      workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, officer: demoPerson,
        deputy: demoOvDeputy, inspector: demoOvSecondInspector, auditor: demoOvAuditor });
  }
  // Opt-in festival control seed (never in tests): module active at A and B, FE-1 … FE-13 as synthetic fixtures, a live festival at A with shifts, a
  // notice, a count and an incident, and a draft plan at B.
  if (demoFestivalSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedFestival(hospitalityStore, { clock, registry: registryStore, ritualDelivery, evidenceLog: evidence,
      workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, officer: demoPerson,
        planApprover: demoApprover, control: demoFestivalControl, marshal: demoMarshal, secondMarshal: demoSecondMarshal, volunteer: demoVolunteer });
  }
  // Opt-in tenders, contracts and works seed (never in tests): module active at A and B, TW-1 … TW-12 as synthetic fixtures, verified vendors, a published tender with a bid at A.
  if (demoTendersSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedTenders(hospitalityStore, { clock, registry: registryStore, workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)), tenderPortal: simulatedPortal(), sanitationPayout: payoutProvider },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, officer: demoTenderOfficer, sanctioner: demoApprover, vendorRefs: [...tenderVendorRefs, 'SYN-REG-1003'] });
  }
  // Opt-in pilgrim amenities seed (never in tests): module active at A and B, AM-1 … AM-12 as synthetic fixtures, points of every kind at A with fees,
  // deposits, barbers, parking, a vehicle service and routes, and a footwear stand at B.
  if (demoAmenitiesSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedAmenities(hospitalityStore, { clock, registry: registryStore, evidenceLog: evidence, grievanceKey: processKey,
      workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, officer: demoPerson,
        feeApprover: demoApprover, supervisor: demoAmenitySupervisor, attendant: demoAmenityAttendant, parking: demoParkingAttendant, barber: demoBarber, secondBarber: demoSecondBarber });
  }
  // Opt-in institutional extensions seed (never in tests): six capabilities at A (mantapa and education at B), IN-1 … IN-14 as synthetic fixtures, a hall,
  // programmes, a publication, a course, goshala animals, a scheme with an award, an affiliated charity and published public cards.
  if (demoInstitutionsSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedInstitutions(hospitalityStore, { clock, registry: registryStore, ritualDelivery, evidenceLog: evidence,
      workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) },
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, officer: demoPerson, admin: demoApprover,
        supervisor: demoInstitutionSupervisor, helpdesk: demoHelpdesk, accountant: demoSanitationAccountant, teacher: demoPriest });
  }
  // Opt-in jewellery and heritage seed (never in tests): funds and heritage active at A and B, JH-1 … JH-10 as synthetic fixtures, valued items at A and B,
  // a requested ritual issue, simulated insurance cover and a damage incident at A.
  if (demoHeritageSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedHeritage(hospitalityStore, { clock, registry: registryStore, ritualDelivery, evidenceLog: evidence, heritageFunds: fundStore, heritageInsurer: localInsurerSimulator(clock),
      workforce: async institution => [...accounts.values()].filter(a => a.assignments.some(x => x.institution === institution)) }, fundOptions,
      pair as { id: string; stateScope: string; jurisdiction: string }[], { operator: demoRegistryOperator, approver: demoRegistryApprover, decider: demoPerson, clerk: demoAssetCustodian, custodian: demoSecondCustodian,
        valuer: demoAssetValuer, finance: demoFinanceApprover, admin: demoApprover, officer: demoPerson, priest: demoPriest, accountant: demoPerson });
  }
  // Opt-in procurement and stores seed (never in tests): temples A and B with prasada active, ingredients, requests, a receipt and an issue.
  if (demoStoresSeedAllowed(env)) {
    const pair = ['syn-temple-a', 'syn-temple-b'].map(id => registryStore.temples.get(id)).filter(t => !!t);
    await seedStores(hospitalityStore, { clock, registry: registryStore }, pair as { id: string; stateScope: string; jurisdiction: string }[],
      { operator: demoRegistryOperator, approver: demoRegistryApprover, requester: demoPerson, decider: demoApprover, keeper: demoAssetCustodian });
  }
  // UPI: each temple's own Razorpay account, entered on /temple/upi-setup and approved by a second person (src/upi-setup.ts). The demo seeds an
  // approved SYNTHETIC set-up for temple A only (temple B has none) against the local fake gateway. MYPRAYER_UPI_GATEWAY=razorpay-test talks to
  // the real Razorpay TEST environment instead (keys entered on the page); MYPRAYER_UPI_MERCHANTS names a development file of test merchants.
  const fakeGateway = fakeRazorpay(clock);
  const realGateway = env.MYPRAYER_UPI_GATEWAY === 'razorpay-test' || !!env.MYPRAYER_UPI_MERCHANTS;
  const upiGateway = razorpayGateway(realGateway ? {} : { fetch: fakeGateway.fetch });
  const upiVault = memoryVault();
  const upiSettings = memoryUpiSettings();
  const templeView = (t: { id: string; name: string; registryCode: string; jurisdiction?: string; stateScope?: string }) => ({ id: t.id, name: t.name, registryCode: t.registryCode, jurisdiction: t.jurisdiction, stateScope: t.stateScope });
  const upiSetup = makeUpiSetup({ store: upiSettings, vault: upiVault, access, gateway: upiGateway, clock, webhookBase: env.MYPRAYER_UPI_WEBHOOK_BASE ?? origin,
    record: e => evidence.append(e).then(() => undefined),
    registry: { temple: async id => { const t = registryStore.temples.get(id); return t ? templeView(t) : null; }, temples: async () => [...registryStore.temples.values()].map(templeView) } });
  { const a = registryStore.temples.get('syn-temple-a');
    if (a && !realGateway) {
      const id = 'syn-upi-setting-temple-a', at = clock().toISOString();
      await upiVault.put(`upi/${a.id}/${id}/key-secret`, 'syntheticKeySecretA1');
      await upiVault.put(`upi/${a.id}/${id}/webhook-secret`, 'synthetic-webhook-secret-temple-a');
      await upiSettings.insert({ id, institution: a.id, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}), registryCode: a.registryCode, provider: 'razorpay', mode: 'test',
        keyId: 'rzp_test_SYNTHETICA', keyIdMasked: maskKeyId('rzp_test_SYNTHETICA'), keySecretRef: `upi/${a.id}/${id}/key-secret`, webhookSecretRef: `upi/${a.id}/${id}/webhook-secret`,
        status: 'proposed', proposedBy: 'development-fixture', proposedAt: at, version: 1, synthetic: true });
      await upiSettings.update(id, { version: 1, status: 'proposed' }, { status: 'active', decision: { by: 'development-fixture', at, outcome: 'approved', reason: 'SYNTHETIC development fixture, not a temple decision' }, version: 2 });
    } }
  const upiMerchants: UpiMerchants = env.MYPRAYER_UPI_MERCHANTS ? merchantsFromFile(env.MYPRAYER_UPI_MERCHANTS, false) : upiSetup.merchants;
  const upiLinks = memoryUpiLinks();
  const upiCollections = memoryUpiCollections();
  const upiCollect = makeUpiCollect({ store: upiCollections, upi: () => upi, clock, record: e => evidence.append(e).then(() => undefined) });
  upiCollect.onPaid('online-donation', c => hospitality.onlineGiving.settleUpi(c.target!, c.reference!));
  upi = makeUpiPayments({ gateway: upiGateway, merchants: upiMerchants, links: upiLinks, clock,
    ...(realGateway ? {} : { simulatePay: async (link, m) => fakeGateway.pay(m, link.qrId) }),
    record: e => evidence.append(e).then(() => undefined),
    targets: {
      ticketing: { order: id => bookings.order(id), registryCode: async i => registryStore.temples.get(i)?.registryCode ?? null, service: async id => (await bookings.order(id))?.service ?? '',
        applyVerified: (raw, e, source) => bookings.applyVerified(raw, e, source) },
      collect: upiCollect.target,
      ...(hospitality.payments ? { hospitality: { order: id => hospitalityStore.get('payments', id), applyVerified: (raw, e) => hospitality.payments!.applyVerified(raw, e) } } : {}),
    } });
  const server = accessServer(access, origin, oversight, credentialService(credentials, randomBytes(32).toString('hex'), true, clock), true, evidence, undefined, ticketing, registry, offerings, slots, bookings, printing, admission, refunds, reporting, deviceAdmin, gateDevices, () => forwarder.status(), policies, printAgents, funds, hospitality, upi, upiSetup, upiCollect);
  return { upi, upiSetup, upiCollect, upiCollections, upiSettings, upiVault, upiLinks, fakeGateway, upiMerchants, useDirectory, grievanceSeed, ritualDelivery, smsProvider, payoutProvider, hospitalityStore, hospitality, hospitalityRefunds, hospitalityPaymentSecret, accountsSandbox, fundStore, funds, fundAlertLog, server, audit, origin, password, evidence, mart, registryStore, ticketingStore, slotStore, slots, bookingStore, bookings, bookingSecrets, printStore, printing, imageObjects, guestDocObjects, devices, testPrinter, access, admissionStore, admission, refundStore, refundProvider, refunds, reporting, deviceAdmin, gateDeviceStore, gateDevices, forwarder, forwarderState, policyStore, policies, printAgentStore, printAgents, accounts };
}

export async function startDemo(env: Record<string, string | undefined> = process.env, port = Number(env.PORT ?? 8090)) {
  requireLocal(env);
  if (port === 0) port = await new Promise<number>((resolve, reject) => {
    const probe = createProbe().listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address() as { port: number };
      probe.close(() => resolve(free));
    });
    probe.once('error', reject);
  });
  const demo = await createDemo(env, 'http://localhost:' + port);
  // Periodic fund jobs, as in a deployment: alert escalation sweep and cleanup of unreferenced photo objects.
  setInterval(() => { void demo.funds.alerts.sweep().catch(() => undefined); void demo.funds.images.sweep().catch(() => undefined); }, 60_000).unref();
  // Hospitality sweeps: expired online payment orders release their rooms or places; guest IDs past retention are erased.
  setInterval(() => { void demo.hospitality.sweep().catch(() => undefined); }, 30_000).unref();
  await new Promise<void>((resolve, reject) => {
    const server: Server = demo.server;
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  return demo;
}

if (import.meta.main) {
  startDemo().then(({ origin, password, grievanceSeed, hospitality, registryStore }) => {
    console.log('LOCAL DEMO MODE: in-memory synthetic data only, fixture photo verifier. Never run this on a deployed host.');
    console.log('Sign-in is accepted only from ' + origin + ' (exactly this host and port; 127.0.0.1 or another port is refused with origin_denied).');
    console.log('Open ' + origin + '/staff/sign-in  login: ' + demoLogin + '  password: ' + password + '  (or demo OTP ' + demoPhone + ')');
    console.log('Tariff approver login: ' + demoApprover + ' (same local demo password)');
    console.log('Registry logins: ' + demoRegistryOperator + ', ' + demoRegistryApprover + ' (same local demo password)');
    console.log('Catalogue logins: ' + demoCataloguePublisher + ', ' + demoCatalogueReviewer + ' (same local demo password)');
    console.log('Staff and roster logins: ' + demoAccessAdmin + ' (propose), ' + demoTempleSponsor + ' (confirm), ' + demoGrantApprover + ' (approve) (same local demo password)');
    console.log('Fund collection: ' + demoFinanceApprover + ' reviews variances and witnesses hundi counts; ' + demoApprover + ' is a second witness; ' + demoAssetCustodian + ' takes non-cash finds into custody (same local demo password)');
    console.log('Valuables register: ' + demoAssetValuer + ' records valuations (same local demo password)' + (demoFundSeedAllowed(process.env) ? '. Fund collection seeded for Synthetic Temple A (local demo seed).' : '. Set MYPRAYER_DEMO_FUNDS_SEED=local to start with temple A active and sample records.'));
    console.log('Accommodation and prasada: ' + demoApprover + ' approves rates; ' + demoAccommodationSupervisor + ' approves room blocks; Ministry ' + demoRegistryOperator + ' proposes and ' + demoRegistryApprover + ' approves module activation (same local demo password)');
    console.log('Procurement and stores: demo (kitchen-lead) raises requests; ' + demoApprover + ' (appointed-administrator) approves; ' + demoAssetCustodian + ' (asset-custodian) receives and issues; Ministry: demo jurisdiction-reviewer@state@dist-1 or @dist-2' + (demoStoresSeedAllowed(process.env) ? '. Stores seeded for Synthetic Temples A and B (local demo seed).' : '. Set MYPRAYER_DEMO_STORES_SEED=local (with MYPRAYER_DEMO_ROSTER=synthetic) to seed two temples.'));
    console.log('Assets and maintenance: ' + demoAssetCustodian + ' (asset-custodian) registers assets and assigns custody; ' + demoSecondCustodian + ' verifies; demo (kitchen-lead) reports faults; ' + demoMaintenanceSupervisor + ' assigns work orders; ' + demoContractor + ' (contractor) repairs; ' + demoSecondContractor + ' (unassigned contractor); ' + demoWorksCertifier + ' signs off; Ministry: demo jurisdiction-reviewer@state@dist-1 or @dist-2' + (demoAssetsSeedAllowed(process.env) ? '. Assets seeded for Synthetic Temples A and B (local demo seed).' : '. Set MYPRAYER_DEMO_ASSETS_SEED=local (with MYPRAYER_DEMO_ROSTER=synthetic) to seed two temples.'));
    console.log('Property and leases: ' + demoAssetCustodian + ' (asset-custodian, estate clerk) registers property, proposes leases and raises demands; ' + demoApprover + ' (appointed-administrator) approves leases; demo (accountant) records rent receipts; Ministry: demo jurisdiction-reviewer@state@dist-1 or @dist-2, or ministry-finance-reviewer@state' + (demoEstateSeedAllowed(process.env) ? '. Leases seeded for Synthetic Temples A and B (local demo seed).' : '. Set MYPRAYER_DEMO_ESTATE_SEED=local (with MYPRAYER_DEMO_ROSTER=synthetic) to seed two temples.'));
    console.log('Devotee grievances: ' + demoHelpdesk + ' (helpdesk-operator) records complaints for devotees, triages and assigns; ' + demoGrievanceOfficer + ' and ' + demoSecondGrievanceOfficer + ' (grievance-officer) respond and resolve assigned cases; demo (executive-officer) sees overdue and escalated cases; Ministry: demo jurisdiction-reviewer@state@dist-1 or @dist-2; ' + demoRegistryOperator + ' proposes and ' + demoRegistryApprover + ' approves the module per temple. Public page: ' + origin + '/temples/<registry code>/grievances (Kannada; ?lang=en for English)' + (demoGrievancesSeedAllowed(process.env) ? '. Seeded complaints (reference · access code): ' + grievanceSeed.map(x => (registryStore.temples.get(x.temple)?.name ?? x.temple) + ' ' + x.reference + ' · ' + hospitality.grievances.accessCode(x.id)).join('; ') : '. Set MYPRAYER_DEMO_GRIEVANCES_SEED=local (with MYPRAYER_DEMO_ROSTER=synthetic) to seed two temples.'));
    console.log('Ritual calendar: demo (ritual-lead) schedules sevas, assigns priests and cancels; demo (executive-officer) declares blackout days; ' + demoPriest + ', ' + demoSecondPriest + ' (ritual-worker) record their rituals as performed; ' + demoVisitingPriest + ' (ritual-worker at A until three days from now); Ministry: demo jurisdiction-reviewer@state@dist-1 or @dist-2, or state-oversight-reader@state (read only)' + (demoRitualsSeedAllowed(process.env) ? '. Rituals seeded for Synthetic Temples A and B (local demo seed).' : '. Set MYPRAYER_DEMO_RITUALS_SEED=local (with MYPRAYER_DEMO_ROSTER=synthetic) to seed two temples.'));
    console.log('Cleanliness and sanitation: demo (executive-officer) registers areas and drafts checklists; ' + demoApprover + ' (appointed-administrator) approves checklist versions; ' + demoSanitationSupervisor + ' (module-supervisor) schedules, reinspects and reopens; ' + demoSanitationInspector + ' (module-supervisor) inspects; ' + demoCleaner + ', ' + demoSecondCleaner + ' (housekeeper) record rounds and complete corrective actions; ' + demoMaintenanceSupervisor + ' owns repair actions; Ministry: demo state-oversight-reader@state (read only), ' + demoRegistryOperator + ' proposes and ' + demoRegistryApprover + ' decides module changes and SN rules' + (demoSanitationSeedAllowed(process.env) ? '. Sanitation seeded for Synthetic Temples A and B (local demo seed). Operations: crew logins ' + demoCrewOne + ', ' + demoCrewTwo + ' (engagement ' + crewEngagementCode + '), ' + demoCrewOutsider + ' (unengaged vendor, refused), ' + demoSanitationAccountant + ' (records and releases invoices), ' + demoFinanceApprover + ' (approves them), ' + demoAssetCustodian + ' (consumables); simulators: GET /v1/dev/sanitation-simulator/sms and POST /v1/dev/sanitation-simulator.' : '. Set MYPRAYER_DEMO_SANITATION_SEED=local (with MYPRAYER_DEMO_ROSTER=synthetic) to seed two temples.'));
    console.log('Festival control: demo (executive-officer) drafts festival plans, notices and the after-action review; ' + demoApprover + ' (appointed-administrator) approves plans and reviews; ' + demoFestivalControl + ' (module-supervisor) is the control room; ' + demoMarshal + ', ' + demoSecondMarshal + ' (crowd-worker) count and report; ' + demoVolunteer + ', ' + demoSecondVolunteer + ' (volunteer) see their shifts; Ministry: demo jurisdiction-reviewer@state@dist-1 or state-oversight-reader@state (read only)' + (demoFestivalSeedAllowed(process.env) ? '. Festivals seeded for Synthetic Temples A and B (local demo seed).' : '. Set MYPRAYER_DEMO_FESTIVAL_SEED=local (with MYPRAYER_DEMO_ROSTER=synthetic) to seed two temples.'));
    console.log('Reprint approver login: ' + demoTicketingSupervisor + '; other-counter cashier: ' + demoSecondCounter + '; refund approver: ' + demoFinanceApprover + ' (same local demo password)');
    console.log('Assignments: ' + demoAssignments().map(a => a.id).join(', '));
  }, error => { console.error(String(error instanceof Error ? error.message : error)); process.exitCode = 1; });
}
