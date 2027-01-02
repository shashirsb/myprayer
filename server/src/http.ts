import { checkPassword } from './password-policy.ts';
import type { RegistryChange, TempleRecord } from './registry.ts';
import { counterOpening } from './day-plan.ts';
import { taskWords, matchesTask } from './workflow.ts';
import { administration, templeTasks, templeNavigation, adminUrl } from './ministry-admin.ts';
import type { AdminTemple } from './ministry-admin.ts';
import { ministryModulesPage, templeModulesPage } from './module-catalogue-pages.ts';
import { accountsRoles, hospitalityRoleList } from './hospitality-boards.ts';
import type { Crew } from './hospitality-boards.ts';
import { recommend } from './home-action.ts';
import { orientation } from './task-guidance.ts';
import { readFile } from 'node:fs/promises';
import type { credentialService } from './credentials.ts';
import type { OversightStore } from './oversight.ts';
import { approvalLink, decisionReady, ministryWork, templeWork, workload } from './workload.ts';
import { procurementPermissions } from './procurement.ts';
import { accessPanel, areaPanel, cardModules, groupsOf, permissionPanel, staffImage, templeNav, templeOverview, templeShell, title as roleTitle } from './temple.ts';
import { activityByModule, orderThreads, threadModule, threadsFromNav, withReadiness } from './role-view.ts';
import type { Step, TodayWork } from './role-view.ts';
import { fundsReadiness, milestonesBody, milestonesPanel, moduleForPath, moduleHome, readinessLine, roleLabel, soleOfficerReadiness, templeRolesWith, ticketingReadiness } from './module-milestones.ts';
import { moduleAdministrators, replacedByAdministrator } from './module-administrators.ts';
import { buildOrgChart, orgChartRoles, type Holders } from './org-chart.ts';
import { directoryOf } from './festival-ux.ts';
import { pathCard, pathStep, phoneText, ticketingStops } from './eticket-path.ts';
import { sanitationDeskStep, sanitationPeople } from './sanitation-guide.ts';
import type { SanitationPeople } from './sanitation-guide.ts';
import type { People } from './eticket-path.ts';
import { ministryChangeCard, ministryRequestCard, modulePrerequisites, moduleRequestForm, modulePathCard, prerequisiteMilestone, readinessStops, rulesLine } from './module-path.ts';
import { moduleMeta } from './module-catalogue.ts';
import { key as requestKeyFor } from './hospitality-view.ts';
import { fundTempleRoles } from './fund-ux.ts';
import { assignTicketsGuide, catalogueGuide, devicesGuide, escalatedNote, gateGuide, guided, itemGuide, itemState, newItemGuide, policiesGuide, queueGuide, reviewGuide, reviewQueueGuide, settlementGuide, slotsGuide, tillsGuide, verificationGuide } from './eticket-pages.ts';
import type { CatalogueViewer } from './eticket-pages.ts';
import type { Readiness } from './module-milestones.ts';
import type { TempleCaps } from './temple.ts';
import { Panel } from './drawer.ts';
import { firstHiresPage, firstHiresUrl } from './first-hires.ts';
import { verificationPage } from './workflow-verification.ts';
import { drawer as panel, drawer as buildPanel, escapeHtml } from './drawer.ts';
import { stationLabel } from './layout.ts';
import { catalogueUrl, itemUrl, ticketingDrawer } from './ticketing-drawer.ts';
import { cashierWork, counterPage, counterUrl } from './counter-view.ts';
import { tillsPage } from './till-view.ts';
import { buildReport, reportCsv, reportKinds } from './people-reports.ts';
import type { ReportKind } from './people-reports.ts';
import { usersPage, personPage, addPersonPage, usersUrl, type UsersContext } from './users-page.ts';
import { staffPage, enrollmentPage } from './staff-view.ts';
import { transfersPage } from './transfers-page.ts';
import type { makePolicies } from './policy.ts';
import type { makePrintAgents } from './print-agent.ts';
import { policiesPage, policiesUrl } from './policy-view.ts';
import { changeUrl, entryUrl, officerHandoffText, ministryRegistryDrawer, templeSettingsDrawer, templeSettingsUrl } from './registry-drawer.ts';
import type { makeRegistry } from './registry.ts';
import { reviewOf, type makeOfferings } from './offerings.ts';
import type { makeSlots } from './slots.ts';
import type { makeBookings } from './bookings.ts';
import type { UpiPayments } from './upi-payments.ts';
import { UpiRefusal } from './upi-payments.ts';
import type { UpiSetup } from './upi-setup.ts';
import type { UpiCollect } from './upi-collect.ts';
import { UpiCollectRefusal, collectPaths } from './upi-collect.ts';
import { upiReadinessPage, upiSetupPage, upiSetupUrl } from './upi-setup-pages.ts';
import type { makePrinting } from './printing.ts';
import type { makeAdmission } from './admission.ts';
import type { makeRefunds } from './refunds.ts';
import { martTotals, traceReceipt } from './lineage.ts';
import type { makeDeviceAdmin } from './device-admin.ts';
import { countersPage } from './counters-page.ts';
import { eticketTodayPage } from './eticket-today.ts';
import { eticketOpsPage } from './eticket-ops-page.ts';
import { devicesDrawer, devicesUrl, ticketAssignments } from './device-view.ts';
import type { makeGateDevices } from './gate-devices.ts';
import { exceptionsDrawer, exceptionsUrl } from './exception-view.ts';
import { sevaListPanel } from './seva-list-view.ts';
import { lineageLookup, lineagePage } from './lineage-view.ts';
import type { MartRow } from './evidence.ts';
import { refundSection, refundsDrawer, refundsUrl, settlementDrawer } from './refund-view.ts';
import { gateDrawer } from './admission-view.ts';
import { printingSection, reprintsDrawer, reprintsUrl } from './print-view.ts';
import { createHash, randomUUID as printKey } from 'node:crypto';
import type { makeFunds } from './funds.ts';
import { traceFund } from './funds.ts';
import type { makeHundi } from './hundi.ts';
import type { FundOnlineService } from './fund-online.ts';
import { couponVerifyPage, receiptVerifyPage, stayVerifyPage } from './fund-verify-view.ts';
import { onlineSection, onlineDcCards } from './fund-online-view.ts';
import type { FundCorrections } from './fund-corrections.ts';
import { fundReportCsv, fundReportKinds, isFundReportKind } from './fund-reports.ts';
import { stayReportCsv, stayReportKinds, isStayReportKind, translateStayReport, stayReportKn } from './stay-reports.ts';
import { foodDashHtml, foodReportCsv, foodReportKinds, isFoodReportKind, translateFoodReport } from './food-reports.ts';
import { storesDashHtml, storesReportCsv, storesReportKinds, storesReportKn, isStoresReportKind, translateStoresReport } from './stores-reports.ts';
import type { StoresReportKind } from './stores-reports.ts';
import { ritualDashHtml, ritualReportCsv, ritualReportKinds, ritualReportKn, isRitualReportKind, translateRitualReport } from './ritual-reports.ts';
import type { RitualReportKind } from './ritual-reports.ts';
import type { FoodReportKind } from './food-reports.ts';
import type { StayReportKind } from './stay-reports.ts';
import type { FundReportKind } from './fund-reports.ts';
import type { FundImages } from './fund-images.ts';
import type { FundCertificates } from './fund-certificates.ts';
import { certificateBlocker } from './fund-certificates.ts';
import type { FundValuables } from './fund-valuables.ts';
import type { FundHeads } from './fund-heads.ts';
import { setCounterNames } from './fund-view.ts';
import { fundChangeDrawer, fundsListUrl, fundsPage, newFundDrawer } from './fund-heads-view.ts';
import type { FundAlerts } from './fund-alerts.ts';
import type { makeFundBooks } from './fund-books.ts';
import { abilitiesFor, acknowledgementPage, adjustmentSection, alertsSection, boxEditDrawer, certificatePrintPage, certificateSection, certificatesPage, correctionsPage,
  donationCorrectionSection, imageSection, ledgerPage, moduleGuidance, valuableDrawer, valuablesPage } from './fund-extra-view.ts';
import { scheduleSection } from './hundi-schedule-view.ts';
import type { HundiScheduleService } from './hundi-schedule.ts';
import { donationsPage, fundsLineagePage, hundiPage, hundiUrl, ministryFundsPage, ministryFundsUrl, newBoxDrawer, newDonationDrawer, openBoxDrawer, openingDrawer, openingUrl,
  receiptDrawer, receiptPrintPage, receiptUrl, reconcilePage, reconcileUrl, remittanceDrawer } from './fund-view.ts';
import { holdDrawer, holdUrl } from './booking-drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { hospitalityRoutes } from './hospitality-http.ts';
import { cleanlinessPage } from './sanitation-report-page.ts';
import { devoteeMinistryPage, devoteePublicGet, devoteePublicPost, devoteeTemplePage } from './devotee-http.ts';
import { reportFile } from './reports-pages.ts';
import { reportReadPermissions } from './reports.ts';
import { extraJson, extraMinistryPage, extraPublicPage, extraPublicRead, extraTemplePage, extraTempleFile, extraUploads } from './extra-http.ts';
import { hospitalityTemplePage, hospitalityMinistryPage, bookingExtras, couponExtras } from './hospitality-ops-pages.ts';
import { traceHospitality } from './prasada.ts';
import { storesMinistryPage, storesTemplePage } from './stores-pages.ts';
import { storesRoles } from './stores-path.ts';
import { procurementRoles } from './procurement-path.ts';
import { storesPolicy } from './stores-policy.ts';
import { assetsPolicy } from './assets-policy.ts';
import { assetsMinistryPage, assetsReporterPage, assetsTemplePage, assetUrl, workOrderUrl } from './assets-pages.ts';
import { assetRoles } from './assets-path.ts';
import { assetLifecyclePage, lifecycleMine, lifecycleWaiting } from './assets-lifecycle-pages.ts';
import { estatePolicy } from './estate-policy.ts';
import { estateMinistryPage, estateTemplePage } from './estate-pages.ts';
import { grievancePolicy } from './grievance-policy.ts';
import { grievanceRoles } from './grievance-path.ts';
import { grievanceMinistryPage, grievanceTemplePage, ministryGrievancesUrl } from './grievance-pages.ts';
import { grievancePublicPage, publicCsp } from './grievance-public.ts';
import { estateReads } from './estate-http.ts';
import { batch5PublicPage, supportPublicPath, supportPublicPost, supportReads } from './grievance-support-http.ts';
import { ritualsPolicy } from './rituals-policy.ts';
import { ritualsMinistryPage, ritualsTemplePage } from './rituals-pages.ts';
import { ritualMinistryRoles, ritualPeople, ritualRoles } from './rituals-ux.ts';
import { sanitationPolicy } from './sanitation-policy.ts';
import { governancePolicy } from './governance-policy.ts';
import { holdsRole, assignmentWorkspace, allRoles, roleTemplate, needsWorkOrder, isMinistryRole, isPrivilegedPermission } from './roles.ts';
import { topics, guideExtras } from '../assets/staff/guides.js';

import { describeRoles, reviewStages, type MenuRoles } from './guide-roles.ts';
import { staffingPermissions } from './staffing.ts';
import { directory as governanceDirectory, governanceMinistryPage, governanceTemplePage, staffingTemplePage } from './governance-pages.ts';
import type { Ui as GovernanceUi } from './governance-pages.ts';
import { festivalPolicy } from './festival-policy.ts';
import { institutionalMinistryPage, institutionalTemplePage, ministryInstitutionsUrl } from './institutional-pages.ts';
import { institutionalPublicPage } from './institutional-public.ts';
import { institutionalPolicy, isCapability } from './institutional-policy.ts';
import { oversightPolicy } from './oversight-policy.ts';
import { oversightMinistryPage, oversightTemplePage } from './oversight-pages.ts';
import type { OversightPeople } from './oversight-pages.ts';
import { flagQueryKeys } from './oversight-views.ts';
import { tendersPolicy } from './tenders-policy.ts';
import { noContractPage, tendersMinistryPage, tendersTemplePage } from './tenders-pages.ts';
import { noDirectory, pathPermissions } from './tender-path.ts';
import { maintenancePermissions } from './maintenance-bills.ts';
import { maintenanceBillsPage, procurementTemplePage, tenderMarketTemplePage } from './procurement-pages.ts';
import { heritagePolicy } from './heritage-policy.ts';
import { heritageMinistryPage, heritageTemplePage } from './heritage-pages.ts';
import { heritageReportRoute } from './heritage-report-routes.ts';
import { heritageDashHtml } from './heritage-reports.ts';
import { directory as heritageDirectory, heritageRoles } from './heritage-path.ts';
import { festivalMinistryPage, festivalTemplePage, ministryFestivalsUrl } from './festival-pages.ts';
import { amenityPolicy } from './amenities-policy.ts';
import { amenityMinistryPage, amenityTemplePage } from './amenities-pages.ts';
import { actionUrl as sanitationActionUrl, roundUrl as sanitationRoundUrl, sanitationMinistryPage, sanitationTemplePage } from './sanitation-pages.ts';
import { hospitalityPolicy } from './hospitality-policy.ts';
import { frontDeskPage, roomsSetupPage, bookRoomPage, stayPage, governancePage, dcStayCards, closuresPage, dashboardPage, dcStayDashboard, receiptPage } from './accommodation-pages.ts';
import { bookPage, deitiesPage, deityReceiptPage, deityRoles, deityVisitUrl, deskPage, visitPage } from './deity-visits-pages.ts';
import { accommodationUrl, bookingUrl, couponDrawer, couponUrl, hospitalityLineagePage, issueCouponDrawer,
  lookupPage, ministryHospitalityPage, ministryHospitalityUrl, prasadaPage, prasadaSetupDrawer, prasadaUrl } from './hospitality-view.ts';
import { orderPage, countPage, couponsPage, givePage, servePage } from './prasada-counter.ts';
import { itemsPage, timesPage } from './prasada-admin.ts';
import { slotDrawer, slotUrl, slotsDrawer, slotsUrl } from './slots-drawer.ts';
import { legacyStates, ticketingRefusal } from './registry.ts';
import { hospitalityModules } from './hospitality-store.ts';
import { askedOn, ministryApprovalsPage } from './ministry-approvals.ts';
import type { ApprovalRow } from './ministry-approvals.ts';
import { definitionUrl, ministryCatalogueDrawer, ministryCatalogueUrl, offeringUrl, reviewLabel } from './catalogue-drawer.ts';
import type { makeTicketing } from './ticketing.ts';
import { auditPack, auditPage, auditRead } from './audit.ts';
import type { EvidenceLog } from './evidence.ts';
import { eoFirstDay } from './eo-first-day.ts';
import { acknowledgementFacts, appointmentFacts, renderDocument } from './temple-documents.ts';
import { templeProfileDrawer, templeProfileUrl, ministryProfileUrl } from './temple-profile-view.ts';
import type { ProfileExtras } from './temple-profile-view.ts';
import { identitySection } from './module-catalogue-pages.ts';
import { districtsPanel, firstTempleWelcome, ministryImage, ministryNav, ministryOverview, ministryShell, modulePanel, scopeOf, templeDrawer } from './ministry.ts';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AccessError, attemptSeconds, sessionPoll, sessionSeconds } from './access.ts';
import type { makeAccess, Transfer } from './access.ts';
import { districtName } from './district-name.ts';

const attemptCookie = '__Host-myp_attempt';
const staffCookie = '__Host-myp_session';

function cookie(name: string, value = '', age = 0) {
  return `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
}

// Browser shortcuts are scoped to one staff session and one selected assignment.
const workScope = (session: string, assignment: string) =>
  createHash('sha256').update('work-resume-v1|' + session + '|' + assignment).digest('hex');

function readCookie(req: IncomingMessage, name: string) {
  const entries = (req.headers.cookie ?? '').split(';').map(value => value.trim())
    .filter(value => value.startsWith(name + '='));
  const value = entries.length === 1 ? entries[0].slice(name.length + 1) : '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : '';
}

// A UPI payment claimed for this request (src/upi-collect.ts guard) is released again when the request does not succeed.
const upiClaims = new WeakMap<ServerResponse, () => Promise<void>>();
// EP-1 (Shashi 2026-12-19): when the browser itself opens an address that answers with an error (a link, a form sent without the page script,
// a typed URL), it gets a small page with a pop-up in plain words and a way back, never raw {"error":...}. Scripts (fetch) still get JSON.
const requestOf = new WeakMap<ServerResponse, IncomingMessage>();
const errorWords: Record<string, [string, string]> = {
  permission_denied: ['You can’t do this', 'Your jobs do not allow this, or it belongs to another temple. Ask your administrator if you think you should have it.'],
  counter_assignment_required: ['You have no counter yet', 'You are not on a counter right now. Ask your e-ticket administrator to put you on one, then sign in again.'],
  password_change_required: ['Choose a new password first', 'You are using a temporary password. Choose your own password to continue.'],
  fresh_authentication_required: ['Type your password to confirm', 'This change needs you to type your own password again.'],
  fresh_authentication_failed: ['That is not your password', 'Type your own password to confirm this change.'],
  password_incorrect: ['That is not your current password', 'Check the password you were given and try again.'],
  password_length: ['Password length', 'Use 15 to 256 characters. A sentence of several words is easiest to remember.'],
  password_common: ['Choose a stronger password', 'That password is too common or easy to guess.'],
  password_contains_identity: ['Choose a different password', 'The password must not contain your sign-in name or your name.'],
  password_repetitive: ['Choose a different password', 'The password repeats itself or follows a simple pattern.'],
  password_unchanged: ['Choose a new password', 'Use a password you have not used before for this account.'],
  session_ended: ['You were signed out', 'Your sign-in has ended: you or an administrator signed you out, your password changed, or it was idle too long. Sign in again to continue.'],
  staff_session_required: ['Please sign in again', 'Your sign-in has ended. Sign in again and try once more.'],
  forbidden: ['You can’t do this', 'The role you signed in with does not allow this. Sign in with the right role card, or ask your administrator.'],
  authentication_required: ['Please sign in again', 'Your sign-in has ended. Sign in again and try once more.'],
  session_expired: ['Please sign in again', 'Your sign-in has ended. Sign in again and try once more.'],
  assignment_required: ['Choose your role first', 'Pick the role card you are working with, then try again.'],
  assignment_changed: ['Your role or temple changed', 'You switched role or temple in another tab. Reload the page and try again.'],
  not_found: ['Not found', 'This item does not exist any more, or it belongs to another temple.'],
  access_service_unavailable: ['Something went wrong', 'The system could not finish this just now. Wait a moment and try again.'],
};
function browserOpened(req: IncomingMessage | undefined) {
  if (!req) return false;
  const mode = String(req.headers['sec-fetch-mode'] ?? ''), accept = String(req.headers.accept ?? '');
  return mode === 'navigate' || (!mode && accept.includes('text/html') && !accept.includes('application/json'));
}
function errorPage(req: IncomingMessage, status: number, code: string) {
  const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
  const [title0, words0] = errorWords[code] ?? (status >= 500 ? errorWords.access_service_unavailable : ['This could not be done', 'The system said no to this request. Go back and check the details, or ask your administrator.']);
  let [title, words] = [title0, words0];
  // Property and leases says what the page is for and whom to ask, rather than the general words.
  if (/^\/(temple|ministry)\/estate/.test(req.url ?? '') && (code === 'not_found' || code === 'permission_denied')) {
    [title, words] = ['Not available', 'This property, lease or month is not in your temple’s records, or your jobs do not include Property and leases. It is for the estate team: ask the property administrator or the Executive Officer if you need it.'];
  }
  // Donations and hundi: say what the page is for and whom to ask (never reveals whether a record exists elsewhere).
  if (/^\/(temple|ministry)\/(donations|hundi)/.test(req.url ?? '') && (code === 'not_found' || code === 'permission_denied')) {
    [title, words] = ['Not available to your job', 'Donations and hundi are for the temple’s donation, hundi and finance team. Your job here does not include them, or this record is not at your temple. Ask the Executive Officer or the hundi administrator if you need it. Your own work is on the home page.'];
  }
  let back = '/temple';
  // Same site only: compare host names (a proxy in front may pass the host without its port).
  try { const r = new URL(String(req.headers.referer ?? '')); const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    if (r.hostname === host && !r.pathname.startsWith('/v1/')) back = r.pathname + r.search; } catch { /* no usable referer */ }
  const signIn = status === 401 || code === 'authentication_required' || code === 'session_expired' || code === 'staff_session_required';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>' +
    'body{margin:0;font:16px/1.5 "Plus Jakarta Sans",system-ui,sans-serif;background:rgba(26,26,26,.55);min-height:100vh;display:flex;align-items:center;justify-content:center;color:#1a1a1a}' +
    '.pop{background:#fff;border-radius:16px;max-width:440px;width:calc(100% - 40px);box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden}' +
    '.bar{height:8px;background:#c8102e}.in{padding:24px 26px}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 20px;color:#333}' +
    '.row{display:flex;gap:10px;flex-wrap:wrap}a{display:inline-block;padding:10px 18px;border-radius:10px;font-weight:700;text-decoration:none}' +
    'a.main{background:#ffcd00;color:#1a1a1a}a.alt{border:1px solid #ccc;color:#1a1a1a}a:focus-visible{outline:3px solid #1a1a1a;outline-offset:2px}small{display:block;margin-top:16px;color:#555;font-size:12px}</style></head><body>' +
    '<div class="pop" role="alertdialog" aria-labelledby="t" aria-describedby="d"><div class="bar"></div><div class="in"><h1 id="t">' + esc(title) + '</h1><p id="d">' + esc(words) + '</p>' +
    '<div class="row"><a class="main" href="' + esc(signIn ? '/staff/sign-in' : back) + '" autofocus>' + (signIn ? 'Sign in' : 'Go back') + '</a>' + (back !== '/temple' && !signIn ? '<a class="alt" href="/temple">Home</a>' : '') + '</div>' +
    '<small>Reference: ' + esc(code) + ' (' + status + ')</small></div></div></body></html>';
}
function respond(res: ServerResponse, status: number, body: object, cookies: string[] = []) {
  const release = upiClaims.get(res);
  if (release) { upiClaims.delete(res); if (status >= 300) release().catch(() => undefined); }
  const req = requestOf.get(res), code = (body as { error?: unknown }).error;
  // Red Team RT0-N1: a browser that opens a protected page without a live session goes to the sign-in page (APIs and scripts still get the 401 JSON).
  if (status === 401 && req?.method === 'GET' && browserOpened(req) && ['staff_session_required', 'authentication_required', 'session_expired'].includes(String(code))) {
    res.writeHead(302, { location: '/staff/sign-in', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(cookies.length ? { 'set-cookie': cookies } : {}) });
    return res.end();
  }
  if (status === 403 && code === 'password_change_required' && req?.method === 'GET' && browserOpened(req)) {
    res.writeHead(302, { location: '/staff/change-password', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    return res.end();
  }
  if (status >= 400 && typeof code === 'string' && req && browserOpened(req)) {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", ...(cookies.length ? { 'set-cookie': cookies } : {}) });
    return res.end(errorPage(req, status, code));
  }
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    ...(cookies.length ? { 'set-cookie': cookies } : {}),
  });
  res.end(JSON.stringify(body));
}

// The body is read once per request: the UPI guard reads it before the endpoint does (same object, so the guard's verified amount reaches it).
const parsedBodies = new WeakMap<IncomingMessage, Record<string, unknown>>();
// Red Team Phase 4: a money request that names another temple than the one the session works in is refused, never silently recorded at the session's temple.
const foreignTempleFields = ['institution', 'templeId', 'temple'] as const;
async function refuseForeignTemple(access: { activeActor(session: string): Promise<{ assignment?: { institution?: string } }> }, session: string, body: Record<string, unknown>) {
  const named = foreignTempleFields.map(k => body[k]).filter((v): v is string => typeof v === 'string' && v !== '');
  if (!named.length) return;
  const mine = (await access.activeActor(session)).assignment?.institution;
  if (mine && named.some(v => v !== mine)) throw new AccessError(409, 'temple_mismatch');
}
async function json(req: IncomingMessage, limit = 16384) {
  const seen = parsedBodies.get(req);
  if (seen) return seen;
  const body = await readJson(req, limit);
  parsedBodies.set(req, body);
  return body;
}
async function readJson(req: IncomingMessage, limit: number) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new AccessError(415, 'json_required');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw new AccessError(413, 'request_too_large');
    chunks.push(chunk);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch { /* Reject malformed input below. */ }
  throw new AccessError(400, 'invalid_json');
}

function field(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max) throw new AccessError(400, 'invalid_field');
  return value;
}

// What the Temple details page shows besides the registry record: the temple identity (a tab of that page), who holds the office line, and the
// results of an ITMS code lookup or a document-reference check (?itms=, ?verify=). Every read is authorised by its own service.
async function profileExtras(deps: { registry: ReturnType<typeof makeRegistry>; access: ReturnType<typeof makeAccess>; hospitality?: HospitalityServices }, session: string,
  temple: TempleRecord, changes: RegistryChange[], query: URLSearchParams, mode: 'temple' | 'ministry'): Promise<ProfileExtras> {
  const { registry, access, hospitality } = deps;
  const extras: ProfileExtras = {};
  const identity = hospitality ? await hospitality.templeIdentity.versions(session, mode === 'ministry' ? temple.id : undefined).catch(() => null) : null;
  if (identity) { extras.identityHtml = identitySection(identity, mode === 'temple' ? templeProfileUrl : ministryProfileUrl(temple.id)); extras.identityNames = identity.current?.content.names ?? null; }
  const dc = await access.soleOfficer(session, temple.stateScope, temple.jurisdiction).catch(() => null);
  const holders = await access.roleHolders(session, temple.id, ['executive-officer'], temple.jurisdiction).catch(() => ({} as Record<string, { name: string; login?: string }[]>));
  const eo = holders['executive-officer']?.[0];
  const appointment = changes.find(c => c.kind === 'officer' && c.status === 'approved');
  extras.organisation = { dc: dc?.name, ...(eo ? { eo: { name: eo.name, login: eo.login } } : {}), ...(appointment?.decision ? { eoAppointedOn: appointment.decision.at } : {}),
    ...(appointment?.decision?.order ? { order: { reference: appointment.decision.order.reference, validUntil: appointment.decision.order.validUntil } } : {}) };
  const verify = query.get('verify'), itms = query.get('itms');
  if (verify) extras.verify = { asked: verify.trim().toUpperCase().slice(0, 40), result: await registry.verifyDocument(session, verify) };
  if (itms) extras.itms = { asked: itms.trim().slice(0, 12), result: await registry.itmsLookup(session, itms) };
  return extras;
}

// Stable paths for the query URLs used before the sidebar layout (docs/design/LAYOUT.md §4.1). Pure mapping: no authorization here.
export function legacyUrl(path: string, q: URLSearchParams): string | null {
  const enc = (value: string | null) => encodeURIComponent(value ?? '');
  if (path === '/temple') {
    const area = q.get('area'), view = q.get('view'), permission = q.get('permission');
    if (!area) return null;
    if (permission) return '/temple/access/' + enc(area) + '?permission=' + enc(permission);
    if (area === 'tariff') {
      if (view === 'catalogue') return q.get('item') ? itemUrl(q.get('item')!) : catalogueUrl;
      if (view === 'new' || view === 'statewide') return catalogueUrl + '/' + view;
      if (view === 'settings') return '/temple/settings';
      if (view === 'slots') return slotsUrl(q.get('item') ?? '');
      if (view === 'slot') return slotUrl(q.get('slot') ?? '');
    }
    if (area === 'ticket' && view === 'hold') return holdUrl(q.get('hold') ?? '');
    if (area === 'ticket' && view === 'reprints') return '/temple/reprints';
    if (area === 'admission') return view === 'exceptions' ? '/temple/gate/exceptions' : '/temple/gate';
    if (area === 'refund') return '/temple/refunds';
    if (area === 'finance') return '/temple/finance' + (q.get('from') || q.get('to') ? '?' + new URLSearchParams([...(q.get('from') ? [['from', q.get('from')!]] : []), ...(q.get('to') ? [['to', q.get('to')!]] : [])]).toString() : '');
    if (area === 'device') return '/temple/devices';
    return '/temple/access/' + enc(area);
  }
  const module = q.get('module'), view = q.get('view');
  if (view === 'districts' && !module) {
    const temple = q.get('temple'), detail = q.get('detail');
    return '/ministry/districts' + (temple ? '/' + enc(temple) + (detail ? '?detail=' + enc(detail) : '') : '');
  }
  if (module === 'registry') {
    if (q.get('entry')) return entryUrl(q.get('entry')!);
    if (q.get('change')) return changeUrl(q.get('change')!);
    return '/ministry/registry' + (view === 'onboard' ? '/onboard' : '');
  }
  if (module === 'catalogue') {
    if (q.get('definition')) return definitionUrl(q.get('definition')!);
    if (q.get('offering')) return '/ministry/catalogue/offerings/' + enc(q.get('offering'));
    return ministryCatalogueUrl + (view === 'publish' ? '/publish' : '');
  }
  if (module === 'audit') return '/audit';
  if (module) return '/ministry/modules/' + enc(module);
  return null;
}
// Counter landing: holds are created by the sales channel (API only today); the cashier opens one by its reference.
function counterPanel(templeName: string, manage=false) {
  return panel({ id: 'page-title', title: 'Find a sale', subtitle: templeName, close: '/temple',
    body: (manage ? '<p class="note"><a href="/temple/counter/tickets">Assign tickets</a> · Choose which tickets each counter can sell.</p>' : '') +
      '<p class="note">Enter the sale reference to check payment and ticket status.</p>' +
      '<form class="filters" method="get" action="/temple/counter" data-hold-lookup role="search" aria-label="Find a sale"><label>Sale reference <input name="hold" required maxlength="64" spellcheck="false" autocomplete="off"></label>' +
      '<button type="submit">Find sale</button></form>' +
      '<p class="note">Ask the cashier for the full reference shown in Sale details.</p>' });
}

export function accessServer(access: ReturnType<typeof makeAccess>, portalOrigin: string, oversight?: OversightStore, credentials?: ReturnType<typeof credentialService>, demoOtp = false, evidence?: EvidenceLog, ready?: () => Promise<boolean>, ticketing?: ReturnType<typeof makeTicketing>, registry?: ReturnType<typeof makeRegistry>, offerings?: ReturnType<typeof makeOfferings>, slots?: ReturnType<typeof makeSlots>, bookings?: ReturnType<typeof makeBookings>, printing?: ReturnType<typeof makePrinting>, admission?: ReturnType<typeof makeAdmission>, refunds?: ReturnType<typeof makeRefunds> & { scriptProvider?(outcome: string): void },
  // The reporting mart as analysts read it (deduplicated). The demo adds local controls to forward, interrupt and replay delivery.
  reporting?: { rows(): Promise<MartRow[]>; dev?: { forward(failNext?: number): Promise<{ sent: number; pending: number; error?: string }>; replay(): Promise<number> } },
  deviceAdmin?: ReturnType<typeof makeDeviceAdmin>, gateDevices?: ReturnType<typeof makeGateDevices>,
  // Outbox forwarder status (aggregates only), served to loopback callers only (opt-in; see docs/modules/outbox-forwarder.md).
  outboxStatus?: () => Promise<object>, policies?: ReturnType<typeof makePolicies>, printAgents?: ReturnType<typeof makePrintAgents>,
  // Fund collection (docs/modules/fund-collection.md): donations, reconciliation, hundi. Off when not wired.
  funds?: { donations: ReturnType<typeof makeFunds>; hundi: ReturnType<typeof makeHundi>; corrections?: FundCorrections; images?: FundImages; certificates?: FundCertificates;
    valuables?: FundValuables; alerts?: FundAlerts; books?: ReturnType<typeof makeFundBooks>; heads?: FundHeads; online?: FundOnlineService; schedule?: HundiScheduleService;
    // Local demo only: show how to start with seeded sample data, and allow tests to run the alert sweep on demand.
    demoSeedHint?: boolean; devAlertSweep?: boolean },
  // Accommodation and food/prasada (docs/modules/accommodation-prasada.md). Off when not wired.
  hospitality?: HospitalityServices,
  // Shared UPI layer (src/upi-payments.ts): per-temple merchant QR, gateway webhook. Off when not wired; refused in production.
  upi?: UpiPayments,
  // Per-temple UPI set-up (src/upi-setup.ts): keys of the temple's own Razorpay account, second-person approval, connection test.
  upiSetup?: UpiSetup,
  // UPI for every other counter and online payment (src/upi-collect.ts): QR for an amount, verified payment reference.
  upiCollect?: UpiCollect) {
  const entryNote = 'Identity & Access';
  const pageCsp = "default-src 'none'; img-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; media-src mediastream: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
  const html = (res: ServerResponse, content: string, status = 200) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': pageCsp });
    return res.end(content);
  };
  // MA-1: e-tickets and donations and hundi open through the same module requests as every other module (administrator, EO, District
  // Commissioner). Their own services hold the state and the Ministry's change.
  hospitality?.moduleCatalogue.bindExternal({
    ...(registry ? { ticketing: { label: 'E-tickets, darshan and seva', state: async (t: TempleRecord) => t.ticketing.state,
      propose: async (session: string, t: TempleRecord, to: string, reason: string) => {
        const kinds = to === 'retired' ? [] : t.ticketing.kinds.length ? t.ticketing.kinds : ['darshan', 'seva'];
        const r = await registry.proposeTicketing(session, { temple: t.id, state: to, reason, ...Object.fromEntries(kinds.map((k: string) => [k, 'on'])) });
        return { id: r.change };
      },
      decide: (session: string, change: string, reason: string) => registry.approve(session, { change, reason }) } } : {}),
    ...(funds ? { funds: { label: 'Donations and hundi', state: async (t: TempleRecord) => (await funds.donations.module(t.id)).state,
      propose: (session: string, t: TempleRecord, to: string, reason: string) => funds.donations.proposeModule(session, { temple: t.id, state: to, reason }),
      decide: (session: string, change: string, reason: string) => funds.donations.decideModule(session, { change, decision: 'approve', reason }) } } : {}),
  });
  // The temple workspace of the active assignment: what it can reach (each flag mirrors the check of its route below) and its display name.
  async function templeFor(session: string) {
    const { active } = await access.profile(session);
    if (active?.workspace !== 'temple') throw new AccessError(403, 'temple_assignment_required');
    const identity = await access.workspaceIdentity(session).catch(() => undefined);
    return templeMenu(active, identity);
  }
  type Seat = NonNullable<Awaited<ReturnType<typeof access.profile>>['active']>;
  async function templeMenu(active: Seat, identity?: Awaited<ReturnType<typeof access.workspaceIdentity>>, templateOnly = false) {
    const groups = groupsOf(active);
    const has = (...permissions: string[]) => permissions.some(p => active.permissions.includes(p));
    const caps: TempleCaps = {
      // Refund checks run at every temple (every refund ends with the EO); other checks only where the EO decides.
      verification: !!hospitality && (!!active.eoFinal && (active.role==='executive-officer'||active.permissions.some(p=>p.startsWith('verify.'))) || active.permissions.includes('verify.refunds')),
      catalogue: !!ticketing && groups.has('tariff'), addItem: has('tariff.propose'), statewide: !!offerings && !!ticketing && groups.has('tariff'),
      // Pre-GCP batch 6: devotee services hub (ticketing, accommodation, prasada, amenities and fund roles; each page's service decides).
      devotee: !!hospitality && has('ticket.issue', 'ticket.lookup', 'slot.configure', 'tariff.read', 'tariff.approve', 'policy.approve', 'room.booking.read', 'meal.shift.read', 'donation.receipt.issue', 'finance.reconcile', 'catalogue.offering.submit', 'temple.operations.read', 'support.request.read'),
      registry: !!registry && groups.has('tariff'), counter: !!bookings && groups.has('ticket'), tills: !!hospitality && has('ticket.issue', 'staff.session.end', 'finance.reconcile', 'adjustment.approve'), reprints: !!printing && has('ticket.reprint.approve'),
      gate: !!admission && groups.has('admission') && has('admission.redeem'),
      sevaList: !!bookings && groups.has('ticket') && has('sankalpa.read'),
      exceptions: !!admission && has('admission.exception.approve', 'admission.exception.record'),
      refunds: !!refunds && has('refund.approve', 'refund.request', 'verify.refunds'), finance: !!refunds && has('finance.reconcile'),
      selling: has('ticket.issue'), assignTickets: !!deviceAdmin && !!ticketing && has('device.manage'), devices: !!deviceAdmin && has('device.register', 'device.manage'), audit: !!evidence && has('audit.read'),
      // Staff and roster page: any roster or staff-lifecycle permission (the service scopes what each one sees).
      users: has('staff.roster.read') || (holdsRole(active, 'executive-officer') && has('staff.assignment.propose')),
      staff: has('photo.enroll', 'staff.roster.read', 'roster.propose', 'roster.confirm', 'staff.session.end', 'staff.offboard') ||
        (holdsRole(active, 'executive-officer') ? has('staff.assignment.approve') : has('staff.invite')),
      policies: !!policies && has('policy.propose', 'policy.approve', 'refund.approve', 'refund.request', 'admission.exception.approve', 'temple.operations.read', 'finance.reconcile'),
      // UPI set-up (src/upi-setup.ts): the temple's own Razorpay account; the service scopes what each one can do.
      upi: !!upiSetup && has('policy.propose', 'policy.approve', 'temple.operations.read', 'finance.reconcile'),
      // Fund collection: each flag mirrors the service check behind its page (src/funds.ts, src/hundi.ts).
      donations: !!funds && has('donation.receipt.issue', 'finance.reconcile', 'adjustment.approve', 'temple.operations.read'),
      reconcile: !!funds && has('finance.reconcile', 'adjustment.approve'),
      hundi: !!funds && has('hundi.count.record', 'temple.operations.read', 'finance.reconcile', 'adjustment.approve', 'asset.custody.record'),
      fundsAudit: !!funds && !!evidence && has('audit.read'),
      valuables: !!funds?.valuables && has('asset.read', 'asset.custody.record', 'asset.valuation.record', 'hundi.count.record', 'temple.operations.read', 'finance.reconcile', 'adjustment.approve', 'audit.read'),
      certificates: !!funds?.certificates && has('finance.reconcile', 'adjustment.approve'),
      ledger: !!funds?.books && has('finance.reconcile', 'adjustment.approve', 'audit.read'),
      corrections: !!funds?.corrections && has('donation.receipt.issue', 'finance.reconcile', 'adjustment.approve', 'hundi.count.record', 'temple.operations.read'),
      // TF-1 Funds page: the Hundi administrator, the EO and the temple's finance readers (src/fund-heads.ts view).
      fundHeads: !!funds?.heads && has('finance.reconcile', 'adjustment.approve', 'temple.operations.read'),
      // Accommodation and prasada: each flag mirrors the read rule of its service (src/accommodation.ts, src/prasada.ts).
      accommodation: !!hospitality && has('room.booking.read', 'room.booking.write', 'room.checkin', 'room.checkout', 'room.block.approve', 'room.charge.dispute', 'slot.configure', 'tariff.propose', 'tariff.approve', 'temple.operations.read'),
      prasada: !!hospitality && has('meal.shift.read', 'meal.fulfil', 'meal.stock.record', 'ticket.issue', 'slot.configure', 'tariff.propose', 'tariff.approve', 'temple.operations.read'),
      prasadaServe: !!hospitality && has('meal.fulfil'),
      prasadaGive: !!hospitality && has('meal.fulfil', 'ticket.issue'),
      prasadaTimes: !!hospitality && has('slot.configure', 'meal.stock.record'),
      prasadaSetup: !!hospitality && has('slot.configure', 'meal.stock.record', 'tariff.propose', 'tariff.approve'),
      hospitalityAudit: !!hospitality && !!evidence && has('audit.read'),
      // Module 6 operations (each mirrors its service's read rule: src/housekeeping.ts, src/kitchen.ts, src/hospitality-accounts.ts).
      housekeeping: !!hospitality && has(...hospitalityPolicy.permissions.housekeeping.read, 'room.task.complete'),
      kitchen: !!hospitality && has(...hospitalityPolicy.permissions.kitchen.read),
      foodCompliance: !!hospitality && has(hospitalityPolicy.permissions.rates.approve, hospitalityPolicy.permissions.configure),
      hospitalityAccounts: !!hospitality && has(...hospitalityPolicy.permissions.accounts.read),
      // Procurement and stores (mirrors src/stores.ts readOwn).
      stores: !!hospitality && has(...storesPolicy.permissions.read),
      // Asset register and maintenance (mirrors src/assets.ts overview: register readers, or assigned work only).
      assets: !!hospitality && has(...assetsPolicy.permissions.read, ...assetsPolicy.permissions.assigned),
      // Assets sub-pages (menu only; each page and action is still authorized by src/assets.ts and src/assets-lifecycle.ts).
      assetsRegister: !!hospitality && has(...assetsPolicy.permissions.read),
      assetsReport: !!hospitality && has(...assetsPolicy.permissions.report),
      // MA-4: any temple worker (not a contractor) reports a fault and sees the assets they look after (src/assets.ts reportView).
      assetsReporter: !!hospitality && active.role !== 'works-contractor' && !identity?.contracted,
      assetsCheck: !!hospitality && has(...assetsPolicy.permissions.verify),
      assetsLifecycle: !!hospitality && has(...assetsPolicy.permissions.read, 'adjustment.approve', 'finance.reconcile', 'policy.approve'),
      assetsPlanned: !!hospitality && has('work.order.assign', 'asset.custody.record'),
      assetsTags: !!hospitality && has('asset.custody.record'),
      assetsBooks: !!hospitality && has('finance.reconcile'),
      assetsBills: !!hospitality && has(...maintenancePermissions.read, maintenancePermissions.contractor),
      // Temple property and lease revenue (mirrors src/estate.ts overview).
      estate: !!hospitality && has(...estatePolicy.permissions.read),
      estateBank: !!hospitality && has(estatePolicy.permissions.receipt, 'finance.reconcile'),
      // Devotee grievances (mirrors src/grievances.ts overview: help desk, grievance officers, support readers and temple oversight).
      grievances: !!hospitality && has(grievancePolicy.permissions.route, grievancePolicy.permissions.resolve, ...grievancePolicy.permissions.detail, ...grievancePolicy.permissions.oversight),
      grievancesBoard: !!hospitality && has(grievancePolicy.permissions.route, ...grievancePolicy.permissions.oversight),   // Today (the help desk, the EO and oversight); the officers see My work
      grievancesRecord: !!hospitality && has(grievancePolicy.permissions.route),
      grievancesSupport: !!hospitality && has(grievancePolicy.permissions.route, grievancePolicy.permissions.decide, 'temple.operations.read'),   // lost items, missing people, helpline, lists (the auditor is refused these)
      // Calendar and ritual fulfilment (mirrors src/rituals.ts overview: calendar readers, or assigned rituals only).
      rituals: !!hospitality && has(...ritualsPolicy.permissions.read, ...ritualsPolicy.permissions.assigned),
      ritualsFull: !!hospitality && has(...ritualsPolicy.permissions.read),
      ritualsPlan: !!hospitality && has(ritualsPolicy.permissions.schedule),
      ritualsSetup: !!hospitality && has(ritualsPolicy.permissions.configure, ritualsPolicy.permissions.qualifyRecord, ritualsPolicy.permissions.qualifyVerify),
      ritualsRefunds: !!hospitality && has(...ritualsPolicy.permissions.read, ritualsPolicy.permissions.refundApprove, ritualsPolicy.permissions.refundCheck),
      // Staff & Governance (mirrors src/governance-bodies.ts and src/staffing.ts overviews).
      governance: !!hospitality && has(...governancePolicy.permissions.read),
      staffing: !!hospitality && has(...staffingPermissions.read),
      // Cleanliness and sanitation (mirrors src/sanitation.ts overview: readers, assigned cleaners and action owners, checklist approvers).
      sanitation: !!hospitality && has(...sanitationPolicy.permissions.read, ...sanitationPolicy.permissions.assigned, sanitationPolicy.permissions.approveChecklist, sanitationPolicy.permissions.invoiceRecord,
        sanitationPolicy.permissions.paymentApprove, sanitationPolicy.permissions.paymentRelease, sanitationPolicy.permissions.stockReceive, sanitationPolicy.permissions.stockIssue),
      // Its pages by job: the whole board, the cleaner's own work, scheduling and setup, decisions, contractors and payments, supplies.
      sanitationBoard: !!hospitality && has(...sanitationPolicy.permissions.read),
      sanitationReport: !!hospitality && has(...sanitationPolicy.permissions.read.filter(x => x !== 'audit.read')),
      sanitationSchedule: !!hospitality && has(sanitationPolicy.permissions.schedule),
      sanitationSetup: !!hospitality && has(sanitationPolicy.permissions.configure),
      sanitationDecisions: !!hospitality && has(sanitationPolicy.permissions.approveChecklist, sanitationPolicy.permissions.paymentApprove, sanitationPolicy.permissions.paymentRelease, sanitationPolicy.permissions.invoiceRecord),
      sanitationContracts: !!hospitality && has(...sanitationPolicy.permissions.read, sanitationPolicy.permissions.invoiceRecord, sanitationPolicy.permissions.paymentApprove, sanitationPolicy.permissions.paymentRelease),
      sanitationStock: !!hospitality && has(...sanitationPolicy.permissions.read, sanitationPolicy.permissions.stockReceive, sanitationPolicy.permissions.stockIssue),
      // Festival control (mirrors src/festival.ts overview: readers, marshals and volunteers).
      festivals: !!hospitality && has(...festivalPolicy.permissions.read, festivalPolicy.permissions.staff, festivalPolicy.permissions.report),
      festivalsFull: !!hospitality && has(...festivalPolicy.permissions.read),
      festivalsPlan: !!hospitality && has(festivalPolicy.permissions.configure),
      // Government oversight (mirrors src/oversight-views.ts board: executive officers and temple operations readers).
      oversight: !!hospitality && has(...oversightPolicy.permissions.templeRead),
      // Tenders, contracts and works (mirrors src/tenders.ts overview: board readers, bound panel and sanctioners, contractor staff).
      tenders: !!hospitality && has(...tendersPolicy.permissions.read, tendersPolicy.permissions.evaluate, tendersPolicy.permissions.award, tendersPolicy.permissions.contractor),
      // Its pages by job: the whole board with the vendor register (readers), the tender or contract of a bound person.
      tendersBoard: !!hospitality && has(...tendersPolicy.permissions.read),
      tendersContractor: !!hospitality && has(tendersPolicy.permissions.contractor) && !has(...tendersPolicy.permissions.read),
      // Jewellery and heritage (module 15): register readers and ritual recipients.
      heritage: !!hospitality?.heritage && has(...heritagePolicy.permissions.read, heritagePolicy.permissions.recipient),
      // Its pages by job: the whole register (everyone but a priest), the decisions board (administrator, EO, approvers), recording new ornaments.
      heritageRegister: !!hospitality?.heritage && has(...heritagePolicy.permissions.read),
      heritageBoard: !!hospitality?.heritage && has(heritagePolicy.permissions.approve, heritagePolicy.permissions.authorise, 'registry.module.request'),
      heritageIntake: !!hospitality?.heritage && has(heritagePolicy.permissions.custody),
      // Pilgrim amenities (mirrors src/amenities-ops.ts overview: readers, supervisors, counter attendants, barbers and priests).
      amenities: !!hospitality && has(...amenityPolicy.permissions.read, amenityPolicy.permissions.supervise, amenityPolicy.permissions.operate, amenityPolicy.permissions.perform),
      // Its pages by job: the whole board (counters, prices, services, routes), the claims and counts, a counter, a chair.
      amenitiesBoard: !!hospitality && has(...amenityPolicy.permissions.read, amenityPolicy.permissions.supervise),
      amenitiesPrices: !!hospitality && has(amenityPolicy.permissions.configure, amenityPolicy.permissions.fee),
      amenitiesClaims: !!hospitality && has(amenityPolicy.permissions.supervise, amenityPolicy.permissions.decide, amenityPolicy.permissions.approve),
      amenitiesCounter: !!hospitality && has(amenityPolicy.permissions.operate),
      amenitiesChair: !!hospitality && has(amenityPolicy.permissions.perform),
      // Institutional extensions (module 19; mirrors src/institutional.ts overview: readers of the temple's records).
      institutions: !!hospitality && has(...institutionalPolicy.permissions.read),
      institutionsBoard: !!hospitality && has(institutionalPolicy.permissions.configure, institutionalPolicy.permissions.approve, institutionalPolicy.permissions.operate),
      // Reports & Analytics (mirrors src/reports.ts: operations, finance, approval and audit readers of the temple).
      reports: !!hospitality && has(...reportReadPermissions),
    };
    const record = registry && !templateOnly ? await registry.settings(active.institution).catch(() => null) : null;
    // Sidebar and suggestions only. Deep links and write checks use the original service permissions.
    // Case-bound evidence access does not imply access to an unscoped operational register.
    const operational = (...permissions: string[]) => permissions.some(p => p !== 'audit.read' && has(p));
    const visible = {
      ...caps,
      addItem: caps.addItem && (!registry || (!ticketingRefusal(record) && !!record?.ticketing.kinds.length)),
      ledger: caps.ledger && has('finance.reconcile', 'adjustment.approve'),
      valuables: caps.valuables && has('asset.read','asset.custody.record','asset.valuation.record','hundi.count.record','temple.operations.read','finance.reconcile','adjustment.approve'),
      rituals: caps.rituals && operational(...ritualsPolicy.permissions.read, ...ritualsPolicy.permissions.assigned),
      institutions: caps.institutions && operational(...institutionalPolicy.permissions.read),
      heritage: caps.heritage && operational(...heritagePolicy.permissions.read, heritagePolicy.permissions.recipient),
      estate: caps.estate && operational(...estatePolicy.permissions.read),
      hospitalityAccounts: caps.hospitalityAccounts && operational(...hospitalityPolicy.permissions.accounts.read),
      tenders: caps.tenders && (has(...tendersPolicy.permissions.read, tendersPolicy.permissions.evaluate, tendersPolicy.permissions.award) ||
        (!!active.workOrderId && has(tendersPolicy.permissions.contractor))),   // a contractor not yet linked to a tender still gets the menu entry and a clear page
    };
    // Modules not open at this temple: the sidebar shows them as one "Not open" line (src/temple.ts closeModules). Read failures leave the
    // menu as it was.
    if (record && !templateOnly) visible.closed = await closedModules(active.institution, record).catch(() => undefined);
    // The Modules page link: whoever may read the temple's modules page (src/module-catalogue.ts catalogue: registry.module.request or
    // temple.operations.read), i.e. the EO, the appointed administrator and the module administrators.
    visible.modules = !!hospitality && has('registry.module.request', 'temple.operations.read');
    return { active, visible, identity, caps, groups, templeScope: record && {id: active.institution, stateScope: record.stateScope, jurisdiction: record.jurisdiction}, name: record?.name ?? active.institution, registryCode: record?.registryCode };
  }
  async function closedModules(institution: string, record: { ticketing: { state: string } }) {
    const closed: string[] = [];
    const ticketingState = legacyStates[record.ticketing.state] ?? record.ticketing.state;
    if (ticketingState !== 'active') closed.push('ticketing');
    if (['not_requested', 'requested', 'suspended', 'retired'].includes(ticketingState)) closed.push('ticketing-setup');
    if (funds && (await funds.donations.module(institution))?.state !== 'active') closed.push('funds');
    if (hospitality) {
      const states = await hospitality.moduleCatalogue.states(institution);
      for (const m of hospitalityModules) if (states[m] !== 'active') closed.push(m);
    }
    return closed;
  }
  async function ministryFor(session: string) {
    const { active } = await access.profile(session);
    if (active?.workspace !== 'ministry') throw new AccessError(403, 'ministry_assignment_required');
    return ministryMenu(active);
  }
  function ministryMenu(active: Seat) {
    const caps = {
      approvals: !!active.soleOfficer,
      firstHires: holdsRole(active, 'deputy-commissioner') && active.permissions.includes('staff.assignment.approve') && !!active.jurisdiction,
      upiReadiness: !!upiSetup && active.permissions.some(p => p === 'oversight.state.read' || p === 'oversight.jurisdiction.read'),
      // Reports & Analytics: collection summaries of temples in scope (mirrors src/reports.ts).
      reports: !!hospitality && active.permissions.some(p => ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read'].includes(p)),
      districts: !!oversight, registry: !!registry && active.permissions.some(p => /^(registry\.|oversight\.jurisdiction\.read$)/.test(p)), onboard: active.permissions.includes('registry.propose'),
      catalogue: !!offerings && active.permissions.some(p => p.startsWith('catalogue.')), publish: active.permissions.includes('catalogue.definition.publish'),
      review: active.permissions.includes('catalogue.offering.review'),
      funds: !!funds && active.permissions.some(p => ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read', 'registry.propose', 'registry.approve'].includes(p)),
      hospitality: !!hospitality && active.permissions.some(p => ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read', 'registry.propose', 'registry.approve'].includes(p)),
      stores: !!hospitality && active.permissions.some(p => storesPolicy.permissions.ministry.includes(p)),
      assets: !!hospitality && active.permissions.some(p => assetsPolicy.permissions.ministry.includes(p)),
      estate: !!hospitality && active.permissions.some(p => estatePolicy.permissions.ministry.includes(p)),
      grievances: !!hospitality && active.permissions.some(p => [...grievancePolicy.permissions.ministry, 'registry.propose', 'registry.approve'].includes(p)),
      rituals: !!hospitality && active.permissions.some(p => [...ritualsPolicy.permissions.ministry, ritualsPolicy.permissions.sourcePropose, ritualsPolicy.permissions.sourceApprove, ritualsPolicy.permissions.utsavaApprove].includes(p)),
      sanitation: !!hospitality && active.permissions.some(p => [...sanitationPolicy.permissions.ministry, 'registry.propose', 'registry.approve'].includes(p)),
      governance: !!hospitality && active.permissions.some(p => [...governancePolicy.permissions.ministry, ...governancePolicy.permissions.officer, governancePolicy.permissions.inspect, governancePolicy.permissions.recommend, 'registry.propose', 'registry.approve'].includes(p)),
      festivals: !!hospitality && active.permissions.some(p => [...festivalPolicy.permissions.ministry, 'registry.propose', 'registry.approve'].includes(p)),
      oversight: !!hospitality && active.permissions.some(p => [...oversightPolicy.permissions.ministryRead, oversightPolicy.permissions.act, oversightPolicy.permissions.close, oversightPolicy.permissions.inspect,
        oversightPolicy.permissions.exportRequest, oversightPolicy.permissions.exportApprove, 'registry.propose', 'registry.approve'].includes(p)),
      tenders: !!hospitality && active.permissions.some(p => [...tendersPolicy.permissions.ministry, 'registry.propose', 'registry.approve'].includes(p)),
      heritage: !!hospitality?.heritage && active.permissions.some(p => [...heritagePolicy.permissions.ministry, 'registry.propose', 'registry.approve'].includes(p)),
      amenities: !!hospitality && active.permissions.some(p => [...amenityPolicy.permissions.ministry, 'registry.propose', 'registry.approve'].includes(p)),
      institutions: !!hospitality && active.permissions.some(p => [...institutionalPolicy.permissions.ministry, 'registry.propose', 'registry.approve'].includes(p)),
      // Pre-GCP batch 6: devotee services (offering revisions for catalogue reviewers; DS rules for registry operators and approvers).
      devotee: !!hospitality && active.permissions.some(p => ['catalogue.offering.review', 'registry.propose', 'registry.approve', 'oversight.state.read', 'oversight.jurisdiction.read'].includes(p)),
    };
    return { active, caps, nav: ministryNav(active, caps) };
  }
  // The same sidebar rules as the real workspace, evaluated once per server
  // for full role templates. No accounts, sessions or temple data are cached.
  const checksByService=[printing?.workflowReview,refunds?.workflowReview,admission?.workflowReview,policies?.workflowReview];
  async function verificationRows(session:string) {
    // The hospitality desk covers EO-final temples only; refund checks (checksByService) run at every temple.
    const eoFinal=!!(await access.activeActor(session)).assignment?.eoFinal;
    const lists=await Promise.all([eoFinal?hospitality?.verification.list(session):[],ticketing?.verificationQueue(session),...checksByService.map(s=>s?.list(session))]);
    return lists.flatMap(list=>list??[]).sort((a,b)=>a.at.localeCompare(b.at));
  }
  const guideMenus: Partial<Record<string,Promise<MenuRoles>>> = {};
  async function menuRoles(eoFinal = false) {
    const menus: MenuRoles = new Map();
    for (const role of [...allRoles(),...(eoFinal?['workflow-verifier']:[])]) {
      const workspace = assignmentWorkspace(role);
      const seat = { role, workspace, eoFinal, permissions: [...roleTemplate(role,eoFinal)], id: '', institution: '',
        // Include district-scoped first-hire work in the guide index. Actual access still uses the current seat.
        jurisdiction: role==='deputy-commissioner' ? 'district' : undefined, station: undefined, shift: undefined, caseId: undefined,
        workOrderId: needsWorkOrder(role) ? 'assigned' : undefined };
      const nav = workspace === 'ministry' ? ministryMenu(seat).nav
        : templeNav((await templeMenu(seat, { contracted: role === 'works-contractor' }, true)).visible);
      for (const id of new Set(['identity', ...nav.map(g => g.id)])) {
        if (!menus.has(id)) menus.set(id, []);
        menus.get(id)!.push(role);
      }
    }
    return menus;
  }
  // Resolve shortcuts from eligible seats and their real menus. Do not read inactive queues.
  async function assignmentTasks(session: string, scope: unknown, query = '') {
    const seats = await access.taskSeats(session);
    const active = seats.find(a => a.current)!;
    if (scope !== workScope(session, active.id)) throw new AccessError(409, 'assignment_changed');
    const tasks = [];
    const seen = new Set<string>();
    let place = active.jurisdiction ?? active.institution;
    for (const seat of [active, ...seats.filter(a => !a.current)]) {
      const temple = seat.workspace === 'temple' ? await templeMenu(seat, { contracted: seat.contracted }) : null;
      if (temple) place = temple.name;
      const groups = temple ? templeNav(temple.visible) : ministryMenu(seat).nav;
      const role = roleTitle(seat.role);
      const detail = [seat.station, seat.shift, seat.caseId, seat.workOrderId].filter(Boolean).join(' · ');
      for (const group of groups) {
        if (group.id === 'overview') continue;
        for (const link of group.links ?? (group.href ? [{ href: group.href, label: group.label }] : [])) {
          const href = link.href;
          if (!href.startsWith('/' + seat.workspace + '/') && href !== '/audit') continue;
          const issue = seat.permissions.includes('ticket.issue');
          let task = link.label;
          if (href === '/temple/donations' && seat.permissions.includes('donation.receipt.issue') && seat.station) task = 'Record donation';
          if (href === '/temple/counter' && issue) task = 'Sell tickets';
          if (href === '/temple/accommodation/housekeeping' && seat.permissions.includes('room.task.complete')) task = 'Mark rooms ready';
          if (href === '/temple/accommodation' && seat.permissions.includes('room.checkin')) task = 'Check in a guest';
          const key = href + '|' + task;
          if (seat.current) { seen.add(key); continue; }
          if (seen.has(key) && seat.station === active.station && seat.shift === active.shift &&
              seat.caseId === active.caseId && seat.workOrderId === active.workOrderId) continue;
          const keywords = href === '/temple/donations' && task !== 'Record donation' ? 'view receipts' :
            href === '/temple/accommodation' && task !== 'Check in a guest' ? 'rooms availability' :
            taskWords(href, issue);
          if (matchesTask(query, task, link.label, group.label, keywords, role, detail))
            tasks.push({ assignment: seat.id, role, detail, task, module: group.label, href, keywords });
        }
      }
    }
    return { current: roleTitle(active.role), place, tasks };
  }
  // Today's work (src/role-view.ts): the reachable modules as threads of the person's work.
  // Live queues are read through the services, which apply their own permission and scope checks; a refusal leaves the thread without them.
  const quietly = async <T>(read: () => Promise<T>) => { try { return await read(); } catch { return null; } };
  async function activity(personId: string, institution: string | null, auditHref?: string) {
    return evidence ? activityByModule(await evidence.all(), personId, institution, new Date(), 14, auditHref) : new Map<string, Step[]>();
  }
  async function sendWork(res: ServerResponse, session: string, assignment: string, board: ReturnType<typeof workload>, approvalsOnly = false, extra: Record<string, unknown> = {}) {
    if (evidence && !approvalsOnly) board.read('/audit', async add => {
      const v = await auditRead(access, evidence, session, 'audit.read');
      add(v.visible.length, 'Visible audit events', 'info', 'View evidence');
    });
    const result = await board.collect();
    if (approvalsOnly) {
      if ((await access.profile(session)).active?.id !== assignment) return respond(res, 409, { error: 'assignment_changed' });
      return respond(res, 200, { approvals: result.approvals, incomplete: result.incomplete });
    }
    const names = await access.roleNames(session, assignment, [result.role, ...result.reviews.map(r => r.owner), ...result.setup.flatMap(s => s.owners),
      ...(result.opening ? [result.opening.role] : [])]);
    if ((await access.profile(session)).active?.id !== assignment) return respond(res, 409, { error: 'assignment_changed' });
    return respond(res, 200, { ...result, names, ...extra });
  }
  async function templeQueues(session: string, t: Awaited<ReturnType<typeof templeFor>>) {
    const { active, caps } = t;
    const me = await access.activeActor(session);
    const personId = me.personId;
    const has = (p: string) => active.permissions.includes(p);
    const waiting = new Map<string, Step[]>();
    const add = (id: string, steps: Step[]) => { if (steps.length) waiting.set(id, [...(waiting.get(id) ?? []), ...steps]); };
    const money = (minor: number) => 'INR ' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 });
    if (refunds && caps.refunds && has('refund.approve')) {
      const q = await quietly(() => refunds.queue(session));
      add('refunds', (q?.refunds ?? []).filter(r => r.status === 'pending' && (!r.waitingFor || r.requestedBy === personId)).slice(0, 8).map(r => r.requestedBy === personId
        ? { state: 'next', title: 'Refund ' + money(r.amountMinor) + ' (your request)', detail: 'Another approver decides it.', href: '/temple/refunds', at: r.requestedAt, badges: ['Needs another person'] }
        : { state: 'waiting', title: 'Decide refund ' + money(r.amountMinor), detail: r.reason, href: approvalLink('/temple/refunds',r.id), at: r.requestedAt, badges: ['Independent decision'] }));
    }
    if (printing && caps.reprints) {
      const q = await quietly(() => printing.reprintQueue(session));
      add('counter', (q?.pending ?? []).filter(r => !r.waitingFor || r.requestedBy === personId).slice(0, 8).map(r => r.requestedBy === personId
        ? { state: 'next', title: 'Reprint of ticket ' + r.ticketNumber + ' (your request)', detail: 'Another approver decides it.', href: '/temple/reprints', at: r.requestedAt, badges: ['Needs another person'] }
        : { state: 'waiting', title: 'Decide reprint of ticket ' + r.ticketNumber, detail: r.reason, href: approvalLink('/temple/reprints',r.id), at: r.requestedAt, badges: ['Independent decision'] }));
    }
    if (admission && caps.exceptions && has('admission.exception.approve')) {
      const q = await quietly(() => admission.exceptionQueue(session));
      const now = new Date().toISOString();
      add('gate', (q?.exceptions ?? []).filter(e => e.status === 'pending' && e.expiresAt > now && (!e.waitingFor || e.requestedBy === personId)).slice(0, 8).map(e => e.requestedBy === personId
        ? { state: 'next', title: 'Gate exception for ticket ' + e.ticketNumber + ' (your request)', detail: 'Another approver decides it.', href: '/temple/gate/exceptions', at: e.requestedAt, badges: ['Needs another person'] }
        : { state: 'waiting', title: 'Decide gate exception for ticket ' + e.ticketNumber, detail: (e.windowState === 'too_early' ? 'Too early' : 'Too late') + ' · ' + e.reason, href: approvalLink('/temple/gate/exceptions',e.id), at: e.requestedAt, badges: ['Expires ' + e.expiresAt.slice(11, 16) + ' UTC'] }));
    }
    // MA-1: module opening and closing requests from administrators wait for the Executive Officer's approval.
    if (hospitality && holdsRole(active, 'executive-officer') && has('registry.module.request')) {
      const q = await quietly(() => hospitality.moduleCatalogue.awaitingEo(active.institution));
      add('activation', (q ?? []).filter(r => r.requestedBy !== personId).slice(0, 8).map(r => ({ state: 'waiting' as const, title: `Approve: ${r.to === 'active' ? 'open' : 'close'} ${r.module}`,
        detail: r.reason, href: '/temple/modules', at: r.requestedAt, badges: ['Goes to the District Commissioner next'] })));
    }
    // Cashiers: today's open slots on the counter board (places left), so the counter thread starts with the sale.
    const cashier = !!slots && caps.counter && has('ticket.issue');
    if (cashier) {
      const [board, day] = await Promise.all([
        quietly(() => slots!.counterBoard(session)),
        hospitality && caps.tills && active.station ? quietly(() => hospitality.tills.day(session, {})) : null,
      ]);
      const till = day?.tills.find(t => t.cashier.personId === day.personId && t.counter === active.station && t.open);
      if (day && active.station && hospitality) {
        const check = await quietly(() => hospitality.tills.cashTill(active.institution, active.station!, day.personId, new Date()));
        if (check && (check.blocker || till?.stale)) {
          const next = counterOpening(check, !!till?.stale, active.station, t.identity?.contact);
          const missing = check.blocker?.status === 'missing' && !till?.stale;
          add('counter', [{ state: missing ? 'next' : 'waiting', title: missing ? next.detail : next.title + '. ' + next.detail, href: next.href }]);
        }
      }
      if (board?.reason) add('counter', [{ state: 'later', title: board.reason, href: '/temple/counter#open-slots' }]);
      // Holds this cashier opened and has not yet taken payment for come first (they expire), then the slots open for sale.
      add('counter', (board?.holds ?? []).filter(h => h.createdBy === personId && !h.expired).slice(0, 8).map(h => ({ state: 'waiting' as const,
        title: `Take payment: ${h.name} × ${h.quantity}`, href: holdUrl(h.id), at: h.createdAt, detail: `${money(h.totalMinor)} · hold expires at ${new Date(h.expiresAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })} IST`, badges: ['Hold open'] })));
      add('counter', (board?.slots ?? []).filter(r => r.remaining > 0).slice(0, 8).map(r => ({ state: 'next' as const, title: `Sell ${r.name} · ${r.start}–${r.end}`, href: '/temple/counter',
        detail: `${r.date} · ${r.remaining} of ${r.capacity} places left · ${money(r.unitAmountMinor)} each`, badges: r.remaining === 0 ? ['Full'] : r.remaining <= 5 ? ['Few left'] : [] })));
    }
    // Amenity attendants (cashiers bound to an amenity counter): their open counters, for the home's main action.
    if (hospitality && caps.amenities && has('ticket.issue')) {
      const v = await quietly(() => hospitality.amenityOps.overview(session));
      const open = v?.mode === 'counter' ? v.points.filter(p => p.status === 'open') : [];
      if (open.length) add('amenities', [{ state: 'next', title: open.length === 1 ? 'Your counter: ' + open[0]!.name : `Your ${open.length} amenity counters are open`,
        detail: open.length === 1 ? 'Take deposits against a token and check code, and return them on the same.' : open.map(p => p.name).join(' · '), href: '/temple/amenities' }]);
    }
    return { waiting, personId, cashier };
  }
  // Procurement has no menu group of its own; Today and the work counts both show it to the same people.
  const procurementPlace = { id: 'procurement', label: 'Procurement', href: '/temple/procurement', icon: 'box' };
  const seesProcurement = ({ active, caps }: Awaited<ReturnType<typeof templeFor>>) => !!hospitality && (caps.stores || caps.tenders) && procurementPermissions.read.some(p => p !== 'audit.read' && active.permissions.includes(p));
  // The work half of Today: live queues, recent steps from the evidence log and the setup steps of services not open yet.
  // A queue or log that cannot be read leaves Today without it; the page itself always opens.
  async function templeToday(session: string, t: Awaited<ReturnType<typeof templeFor>>): Promise<{ work: TodayWork; waiting: Map<string, Step[]>; ready: Awaited<ReturnType<typeof readinessFor>> }> {
    const { active, caps } = t;
    const nav = templeNav(t.visible);
    if (seesProcurement(t)) nav.push(procurementPlace);
    const [live, ready] = await Promise.all([quietly(() => templeQueues(session, t)),
      readinessFor(session, active.institution, [...new Set([...Object.values(cardModules).flat(), ...nav.map(g => threadModule[g.id]).filter((m): m is string => !!m)])])]);
    const waiting = live?.waiting ?? new Map<string, Step[]>();
    if (waiting.has('activation') && !nav.some(g => g.id === 'activation')) nav.unshift({ id: 'activation', label: 'Modules', href: '/temple/modules', icon: 'modules' });
    const recent = live && await quietly(() => activity(live.personId, active.institution, caps.audit ? '/audit' : undefined));
    const threads = withReadiness(threadsFromNav(nav, recent || new Map(), waiting), ready, active.role);
    const pinned = live?.cashier ? ['counter', 'refunds', 'funds'] : active.role === 'executive-officer' ? ['oversight', 'refunds', 'counter', 'governance', 'festivals', 'funds'] : [];
    return { work: { threads: orderThreads(threads, pinned), canSeeAudit: caps.audit }, waiting, ready };
  }
  // ML-1: the sole Ministry officer's decisions in one list (src/ministry-approvals.ts). Each queue is read by its own service; a queue that
  // cannot be read is named, never shown as empty.
  async function soleApprovals(session: string, m: Awaited<ReturnType<typeof ministryFor>>) {
    const { active, caps } = m;
    const me = await access.activeActor(session);
    const rows: ApprovalRow[] = [], incomplete: string[] = [];
    const names = registry ? await registry.overview(session).catch(() => null) : null;
    const nameOf = (id: string) => names?.temples.find(t => t.id === id)?.name ?? id;
    let cards = '', cardCount = 0;
    if (hospitality) {
      const q = await hospitality.moduleCatalogue.ministryQueue(session).catch(() => null);
      if (!q) incomplete.push('Module requests');
      else {
        cardCount = q.requests.length + q.changes.length;
        cards = await moduleCards(session, active.permissions, q, true).catch(() => { incomplete.push('Module requests'); return ''; });
      }
    }
    if (names) {
      for (const t of names.temples.filter(t => t.ticketing.state === 'requested' && !names.pending.some(c => c.templeId === t.id && c.kind !== 'onboard')))
        rows.push({ title: 'Open e-ticketing setup', temple: t.name, kind: 'E-ticketing', asked: askedOn(t.updatedAt), href: entryUrl(t.id), action: 'Open and approve' });
      for (const c of names.pending) {
        const ticket = c.kind === 'ticketing' || c.kind === 'activation';
        const toActive = c.kind === 'activation' || c.proposed.ticketing?.state === 'active';
        rows.push({ title: c.kind === 'onboard' ? 'Add temple ' + (c.proposed.name ?? c.templeId) : ticket ? (toActive ? 'Switch e-ticketing on' : 'Open e-ticketing setup') : c.kind === 'officer' ? (c.proposed.replaces ? 'Replace the Executive Officer' : 'First Executive Officer') : c.kind === 'amendment' ? 'Change of temple details' : 'Registry change',
          temple: c.kind === 'onboard' ? 'New temple' : nameOf(c.templeId), kind: ticket ? 'E-ticketing' : 'Temple registry', asked: askedOn(c.proposedAt),
          href: c.kind === 'onboard' ? changeUrl(c.id) : c.kind === 'amendment' ? ministryProfileUrl(c.templeId) : entryUrl(c.templeId), action: 'Review and approve' });
      }
    } else if (registry) incomplete.push('Temple registry');
    if (funds) {
      const v = await funds.donations.ministryView(session, institution => funds.hundi.openingsFor(institution)).catch(() => null);
      if (!v) incomplete.push('Donations and hundi');
      else for (const r of v.rows.filter(r => r.pendingChange)) rows.push({ title: r.pendingChange!.to === 'active' ? 'Switch on donations and hundi' : 'Change donations and hundi to ' + r.pendingChange!.to,
        temple: r.temple.name, kind: 'Donations and hundi', asked: askedOn(r.pendingChange!.proposedAt), href: '/ministry/funds', action: 'Approve' });
    }
    if (caps.firstHires) {
      const v = await access.firstHireView(session).catch(() => null);
      if (!v) incomplete.push('Staff approvals');
      else for (const r of v.requests.filter(r => r.state === 'ministry' && ![r.subject, r.proposedBy, r.confirmedBy, r.eoApprovedBy].includes(v.me)))
        rows.push({ title: 'Staff access: ' + r.name + ' (' + roleTitle(r.role) + ')', temple: nameOf(r.institution), kind: 'First staff grant', asked: askedOn(r.createdAt), href: approvalLink(firstHiresUrl, r.id), action: 'Review' });
    }
    if (offerings && caps.review) {
      const pending = await offerings.queue(session, undefined).catch(() => null);
      if (!pending) incomplete.push('Temple offerings');
      else for (const { item, temple } of pending.filter(({ item }) => reviewOf(item).history.filter(x => x.action === 'submit').at(-1)?.by !== me.personId || active.soleOfficer))
        rows.push({ title: 'New ' + (item.kind ?? 'offering') + ': ' + item.name, temple: temple.name, kind: 'Temple offering', href: '/ministry/catalogue/offerings/' + encodeURIComponent(item.id), action: 'Review' });
    }
    const main = ministryApprovalsPage({ name: active.id, scope: 'Karnataka · HRI&CE' + (active.jurisdiction ? ' · ' + active.jurisdiction : ''), cards, cardCount, rows, incomplete });
    return { main, total: cardCount + rows.length };
  }
  async function ministryQueues(m: Awaited<ReturnType<typeof ministryFor>>) {
    const { active, caps } = m;
    const waiting = new Map<string, Step[]>();
    if (oversight && caps.districts) {
      const temples = await quietly(() => oversight.list(active)) ?? [];
      waiting.set('districts', temples.filter(t => t.exceptions > 0 || t.inspection === 'Due').slice(0, 10).map(t => ({ state: 'waiting' as const, title: t.name,
        href: '/ministry/districts/' + encodeURIComponent(t.id), detail: [t.exceptions ? `${t.exceptions} open exception${t.exceptions === 1 ? '' : 's'}` : '', t.inspection === 'Due' ? 'Inspection due' : ''].filter(Boolean).join(' · ') + ' · ' + districtName(t.jurisdiction),
      })));
    }
    return waiting;
  }
  async function ministryToday(session: string, m: Awaited<ReturnType<typeof ministryFor>>): Promise<{ work: TodayWork; waiting: Map<string, Step[]> }> {
    const { nav } = m, audit = nav.some(g => g.id === 'audit');
    const waiting = await ministryQueues(m);
    // Ministry evidence carries the temple it concerns; the person's own actions are shown whatever the temple.
    const recent = await quietly(async () => activity((await access.activeActor(session)).personId, null, audit ? '/audit' : undefined));
    return { waiting, work: { threads: orderThreads(threadsFromNav(nav, recent ?? new Map(), waiting), ['districts', 'oversight', 'governance', 'registry', 'catalogue']), canSeeAudit: audit } };
  }
  // Module readiness milestones for the active temple assignment (src/module-milestones.ts). A failure here never breaks a page: the page then
  // shows as before, and every service still refuses transactions while its module is not active.
  // The people on the "Open e-ticketing" path (src/eticket-path.ts): the temple's own officers and the Ministry registry operators and
  // approvers for its jurisdiction. Read-only lookups of the roster; an unavailable directory leaves the path without names.
  async function ticketingPeople(session: string, temple: { id: string; stateScope: string; jurisdiction: string }): Promise<People> {
    const [ministry, local] = await Promise.all([
      access.roleHolders(session, temple.stateScope, ['registry-operator', 'registry-approver', 'catalogue-reviewer', 'deputy-commissioner'], temple.jurisdiction).catch(() => ({})),
      access.roleHolders(session, temple.id, ['executive-officer', 'ticketing-administrator', 'ticketing-supervisor', 'access-administrator', 'cashier', 'gate-verifier', 'workflow-verifier',
        'finance-approver', 'accountant', 'appointed-administrator']).catch(() => ({})),
    ]);
    // The E-ticket administrator replaced the ticketing supervisor (MA-1): a temple that still has only the old seat shows that person for it.
    const people: People = { ...ministry, ...local };
    if (!people['ticketing-administrator']?.length && people['ticketing-supervisor']?.length) people['ticketing-administrator'] = people['ticketing-supervisor'];
    return people;
  }
  // The people on a module's "Open a module" path (src/module-path.ts): the Ministry registry operators and approvers for the temple's district
  // and the temple's own holders of the roles its milestones name. Read-only, like ticketingPeople.
  async function modulePeople(session: string, temple: { id: string; stateScope: string; jurisdiction: string }, roles: string[]): Promise<People> {
    const [ministry, local] = await Promise.all([
      access.roleHolders(session, temple.stateScope, ['registry-operator', 'registry-approver', 'deputy-commissioner'], temple.jurisdiction).catch(() => ({})),
      access.roleHolders(session, temple.id, [...new Set(['executive-officer', ...roles.filter(r => !['registry-operator', 'registry-approver', 'deputy-commissioner'].includes(r))])]).catch(() => ({})),
    ]);
    return { ...ministry, ...local };
  }
  // Ministry: the open module requests and pending module changes as guided cards (src/module-path.ts), people named with their phones.
  async function moduleCards(session: string, permissions: string[], q: { personId: string; requests: Parameters<typeof ministryRequestCard>[0][]; changes: (Parameters<typeof ministryChangeCard>[0] & { status?: string })[] }, sole = false) {
    if (!registry || (!q.requests.length && !q.changes.length)) return '';
    const { temples } = await registry.overview(session);
    const byId = new Map(temples.map(t => [t.id, t]));
    const cache = new Map<string, Promise<People>>();
    // The person who asked is named too: the module's administrator is not among the roles every card needs, so the roles of the requests are added.
    const askRoles = (id: string) => [...new Set(q.requests.filter(r => r.institution === id).map(r => r.requestedRole).filter((r): r is string => !!r))];
    const peopleOf = (id: string) => { const t = byId.get(id); if (!t) return Promise.resolve({} as People); if (!cache.has(id)) cache.set(id, modulePeople(session, t, askRoles(id))); return cache.get(id)!; };
    const labelOf = (m: string) => m === 'ticketing' ? 'E-tickets' : m === 'funds' ? 'Donations and hundi' : moduleMeta[m as keyof typeof moduleMeta]?.label ?? m;
    const ctx = async (templeId: string, module: string) => {
      const people = await peopleOf(templeId);
      const all = Object.values(people).flat();
      return { templeName: byId.get(templeId)?.name ?? templeId, label: labelOf(module), people, personId: q.personId,
        canForward: permissions.includes('registry.propose'), canDecide: permissions.includes('registry.approve'), sole, nameOf: (id: string) => all.find(p => p.login === id) };
    };
    const cards: string[] = [];
    for (const r of q.requests) cards.push(ministryRequestCard(r, await ctx(r.institution, r.module)));
    for (const c of q.changes) cards.push(ministryChangeCard(c, await ctx(c.templeId, c.module)));
    return cards.join('');
  }
  // The people named on the Donations and hundi screens (src/fund-ux.ts): the temple's fund roles and its Ministry registry officers.
  async function fundPeople(session: string, temple: { id: string; stateScope: string; jurisdiction: string }, eoFinal = false): Promise<People> {
    const [ministry, local] = await Promise.all([
      temple.stateScope ? access.roleHolders(session, temple.stateScope, ['registry-operator', 'registry-approver'], temple.jurisdiction).catch(() => ({})) : {},
      access.roleHolders(session, temple.id, fundTempleRoles).catch(() => ({})),
    ]);
    // Under EO-final decisions the finance approver only reviews: they neither decide nor witness, so no fund screen names them.
    const people: People = { ...ministry, ...local };
    if (eoFinal) delete people['finance-approver']; else people['finance-approver'] ??= [];
    return people;
  }
  // The people on Jewellery & Heritage screens (src/heritage-path.ts): the temple's own custodians, valuers, approvers and priests by name and
  // work mobile. Read-only roster lookup; an unavailable directory leaves the screens with sign-in names, as before.
  async function heritagePeople(session: string, templeId: string, me: string) {
    const [people, eoFinal] = await Promise.all([access.roleHolders(session, templeId, heritageRoles), access.profile(session).then(p => p.active?.eoFinal).catch(() => undefined)]);
    return heritageDirectory(people, me, eoFinal);
  }
  // The people of the cleaning module at the viewer's temple, by what they do (src/sanitation-guide.ts): names and phones in place of ids on
  // the sanitation screens and desk. Read-only roster lookups; an unavailable directory leaves the screens with ids, as before.
  async function sanitationPeopleFor(session: string, active: { institution: string; eoFinal?: boolean }): Promise<SanitationPeople> {
    const sp = sanitationPolicy.permissions, eo = !!active.eoFinal;
    const by = (...permissions: string[]) => [...new Set(permissions.flatMap(p => templeRolesWith(p, eo)))];
    const roles = { configure: by(sp.configure), approve: by(sp.approveChecklist), schedule: by(sp.schedule), inspect: by(...[sp.inspect].flat()), clean: by(sp.perform),
      repair: by('work.order.assign'), accounts: by(sp.invoiceRecord), payment: by(sp.paymentApprove), stock: by(sp.stockIssue), officer: ['executive-officer'] };
    const all = [...new Set([...Object.values(roles).flat(), ...by(sp.crewPerform)])];
    const byRole = await access.roleHolders(session, active.institution, all).catch(() => ({}));
    return sanitationPeople(byRole, roles);
  }

  // The people the oversight screens name (src/oversight-pages.ts): read-only roster lookups; a failure leaves role titles instead of names.
  const oversightPeople = (session: string, stateScope?: string, permissions?: string[]): OversightPeople => ({ stateScope, permissions,
    holders: (institution, roles, jurisdiction) => roles.length ? access.roleHolders(session, institution, roles, jurisdiction).catch(() => ({})) : Promise.resolve({}) });
  // The people the Staff and roster page names (src/access-path.ts): everyone holding a role at the temple and the district's Deputy
  // Commissioners, by name and work mobile. Read-only lookups of the roster; an unavailable directory leaves the page with sign-in names.
  // Users & Roles (src/users-page.ts): everyone at the temple, the roster requests and powers of the viewer, counters for cashiers.
  async function usersContext(session: string, temple: string, institution: string, activeAssignment: string): Promise<UsersContext> {
    const [users, roster, people] = await Promise.all([access.usersAndRoles(session), access.rosterView(session).catch(() => undefined), staffPeople(session, institution)]);
    const counters = deviceAdmin && roster?.caps.propose && !roster.caps.vendor ? await deviceAdmin.staffCounters(session).catch(() => []) : [];
    const eo = people['executive-officer']?.[0];
    return { temple, users, ...(roster ? { roster } : {}), people, counters, activeAssignment, ...(eo ? { approver: eo.name, ...(eo.phone ? { approverPhone: eo.phone } : {}) } : {}) };
  }
  // One role asked for from the Users & Roles forms: the role's whole template for this temple, its station and work/case reference.
  async function userRoleProposal(session: string, role: string, body: Record<string, unknown>, key: string, validUntil: Date, self: { eoFinal?: boolean; singleLine?: boolean }) {
    const pick = (group: unknown) => group && typeof group === 'object' && !Array.isArray(group) ? (group as Record<string, unknown>)[role] : undefined;
    const station = pick(body.station), reference = pick(body.ref);
    const permissions = [...new Set(roleTemplate(role, !!self.eoFinal, !!self.singleLine))];
    const initial = { key, role, permissions, validUntil, ...(typeof station === 'string' && station.trim() ? { station: field(station.trim(), 120) } : {}),
      ...(typeof reference === 'string' && reference.trim() ? { workReference: field(reference.trim(), 80) } : {}) };
    if (role === 'cashier' && (!initial.station || (deviceAdmin && !(await deviceAdmin.staffCounters(session)).some(c => c.id === initial.station)))) throw Object.assign(new AccessError(400, 'counter_required'), { field: 'station.cashier' });
    return initial;
  }
  const rolesOf = (body: Record<string, unknown>) => {
    if (body.roles !== undefined && !Array.isArray(body.roles)) throw new AccessError(400, 'invalid_request');
    const roles = [...new Set(((body.roles ?? []) as unknown[]).map(r => field(r, 80)))];
    // The form sends every ticked role, including the ones already held: a temple administrator can hold 30 or more.
    if (roles.length > 100) throw new AccessError(400, 'too_many_roles');
    return roles;
  };
  const untilOf = (body: Record<string, unknown>) => {
    const text = field(body.validUntil, 40);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(text + 'T23:59:59+05:30') : new Date(text);
  };
  async function staffPeople(session: string, institution: string, temple?: { stateScope: string; jurisdiction: string }): Promise<People> {
    const roles = allRoles().filter(r => !isMinistryRole(r));
    const [local, district] = await Promise.all([
      access.roleHolders(session, institution, roles).catch(() => ({})),
      temple ? access.roleHolders(session, temple.stateScope, ['deputy-commissioner'], temple.jurisdiction).catch(() => ({})) : Promise.resolve({}),
    ]);
    return { ...local, ...district };
  }
  // The people of Property and leases at the viewer's temple (src/estate-desk.ts): estate clerk, accountant and the roles that hold lease
  // approval under the temple's grant model (the EO alone where the EO holds final authority). Read-only; failures leave the cards unnamed.
  async function estatePeople(session: string, institution: string, eoFinal?: boolean): Promise<People> {
    const approvers = ['executive-officer', 'appointed-administrator'].filter(r => templeRolesWith('estate.lease.approve', eoFinal).includes(r));
    return access.roleHolders(session, institution, ['property-administrator', 'asset-custodian', 'accountant', ...approvers]).catch(() => ({}));
  }
  // The people of the accommodation and prasada boards (src/hospitality-boards.ts): who holds each working role at the viewer's temple, by
  // name and work mobile. Read-only; an unavailable directory leaves the boards without names (roles show as "Nobody yet").
  async function hospitalityCrew(session: string, active: { institution: string; eoFinal?: boolean }, accounts = false): Promise<Crew> {
    const eoFinal = !!active.eoFinal;
    const extra = accounts ? Object.values(accountsRoles(eoFinal)).flat() : [];
    const people = await access.roleHolders(session, active.institution, [...new Set([...hospitalityRoleList(eoFinal), ...extra, 'executive-officer', 'maintenance-worker', 'maintenance-supervisor'])]).catch(() => ({}));
    return { people, eoFinal };
  }
  // Temples in the Ministry viewer's scope that asked to open e-ticketing and are not forwarded yet (for the modules page and the desk).
  async function eticketRequests(session: string) {
    if (!registry) return [];
    const { temples, pending } = await registry.overview(session);
    return temples.filter(t => t.ticketing.state === 'requested' && !pending.some(c => c.templeId === t.id && c.kind !== 'onboard'))
      .map(t => ({ templeId: t.id, name: t.name, href: entryUrl(t.id), state: 'Asked to open', kinds: t.ticketing.kinds,
        since: new Date(t.updatedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) }));
  }
  // Staff and governance (src/governance-path.ts): the people a screen names, by role, with their work mobile. Read-only roster lookups;
  // a failed lookup leaves the screens as they were (ids and text boxes).
  const ministryGovRoles = ['department-secretariat', 'jurisdiction-reviewer', 'state-parishat-member', 'district-parishat-member', 'hrice-commissioner',
    'deputy-commissioner', 'assistant-commissioner', 'sanctioner', 'inspector', 'ministry-auditor'];
  const templeRoleList = () => allRoles().filter(r => assignmentWorkspace(r) === 'temple');
  async function governanceUi(session: string, active: { role: string; permissions: string[]; institution: string; eoFinal?: boolean }, temple?: { id: string; stateScope: string; jurisdiction: string } | null): Promise<GovernanceUi> {
    const [ministry, local] = await Promise.all([
      access.roleHolders(session, temple?.stateScope ?? active.institution, ministryGovRoles, temple?.jurisdiction).catch(() => ({})),
      temple ? access.roleHolders(session, temple.id, templeRoleList()).catch(() => ({})) : Promise.resolve({}),
    ]);
    return { dir: governanceDirectory(local, ministry), role: active.role, permissions: active.permissions, eoFinal: !!active.eoFinal,
      templePeople: temple ? undefined : (institution: string) => access.roleHolders(session, institution, templeRoleList()).catch(() => ({})) };
  }
  async function readinessFor(session: string, institution: string, modules: string[], includeContact = true) {
    const out = new Map<string, Readiness>();
    if (!modules.length) return out;
    try {
      const eoFinal = (await access.profile(session)).active?.eoFinal;
      const staff = await access.roleCounts(session).catch(() => null);
      const registryModules = modules.filter(m => m !== 'funds' && m !== 'ticketing');
      if (hospitality && registryModules.length) for (const r of await hospitality.moduleCatalogue.readiness(session, registryModules, staff)) out.set(r.module, r);
      if (funds && modules.includes('funds')) {
        const [m, pending, request] = await Promise.all([funds.donations.module(institution), funds.donations.pendingModuleChange(institution),
          hospitality ? hospitality.moduleCatalogue.latestRequest(institution, 'funds').catch(() => null) : null]);
        out.set('funds', fundsReadiness(m.state, pending, staff,eoFinal, request));
      }
      const temple = registry && modules.includes('ticketing') ? await registry.settings(institution).catch(() => null) : null;
      const devices = temple && deviceAdmin ? await deviceAdmin.counts(institution).catch(() => null) : null;
      const ticketRequest = temple && hospitality ? await hospitality.moduleCatalogue.latestRequest(institution, 'ticketing').catch(() => null) : null;
      if (temple) out.set('ticketing', ticketingReadiness(legacyStates[temple.ticketing.state] ?? temple.ticketing.state, staff,eoFinal, devices, ticketRequest));
      // Prerequisites a service checks itself (Jewellery and heritage needs Donations and hundi open): a first stop on the path, display only.
      for (const [module, r] of out) {
        const pre = modulePrerequisites[module];
        if (!pre || r.milestones.some(m => m.id === 'dependencies')) continue;
        const states = await Promise.all(pre.map(async p => ({ ...p, open: p.module === 'funds' && funds ? (await funds.donations.module(institution).catch(() => null))?.state === 'active' : true })));
        const m = prerequisiteMilestone(states);
        if (m) r.milestones.unshift(m);
      }
      // ML-1: one Ministry officer for this temple's district: the District Commissioner's steps replace the registry operator's and approver's.
      const t = out.size && registry ? await registry.settings(institution).catch(() => null) : null;
      if (t && await access.soleOfficer(session, t.stateScope, t.jurisdiction).catch(() => null)) for (const [k, r] of out) out.set(k, soleOfficerReadiness(r));
    } catch { /* the page renders without its milestone frame */ }
    if (includeContact && hospitality && [...out.values()].some(r => r.milestones.some(m => m.state !== 'done'))) {
      const contact = await hospitality.staffing.myReportingContact(session).catch(() => undefined) ??
        (await access.workspaceIdentity(session).catch(() => undefined))?.contact;
      if (contact) for (const r of out.values()) r.contact = contact;
    }
    return out;
  }
  // Audit pages render inside the shell of the auditor's own workspace.
  async function auditShell(session: string, current: string, main: Panel, side?: Panel) {
    const { active } = await access.profile(session);
    if (active?.workspace === 'ministry') {
      const m = await ministryFor(session);
      const help = 'Ask your Ministry supervisor to check the audit scope and jurisdiction for this assignment.';
      return ministryShell(m.active, m.nav, current, main.options.title, main.page(help, orientation(current, m.active)), { workScope: workScope(session, m.active.id), drawer: side?.drawer(help) });
    }
    const t = await templeFor(session);
    // Audit and lineage pages name the temple by its registry display name.
    main.options.subtitle = main.options.subtitle?.replace(t.active.institution, t.name);
    const contact = await hospitality?.staffing.myReportingContact(session).catch(() => undefined);
    const help = contact ? 'Contact ' + contact + ' first.' : 'Ask the temple access administrator to check your audit assignment.';
    return templeShell(t.active, t.visible, t.name, current, main.options.title, main.page(help, orientation(current, t.active)), { workScope: workScope(session, t.active.id), drawer: side?.drawer(help) });
  }
  // The laptop installer supplies this private file only for synthetic Lotus walkthroughs.
  async function lotusFixturePassword() {
    if (!access.devShortcut() || portalOrigin !== 'https://localhost:9443') return '';
    return readFile('/tmp/myprayer-lotus-username-login', 'utf8').then(value => value.trimEnd(), () => '');
  }
  // Privileged identity changes need fresh authentication: the person types their own password again (ChatGPT Phase 2, section 4).
  const fresh = async (session: string, body: Record<string, unknown>) => {
    if (!credentials) throw new AccessError(404, 'not_found');
    const confirm = typeof body.confirm === 'string' ? body.confirm : '';
    if (!confirm) throw new AccessError(403, 'fresh_authentication_required');
    await credentials.confirm(await access.ownLogin(session), confirm.slice(0, 256));
  };
  const server = createServer(async (req, res) => {
    requestOf.set(res, req);
    return sessionPoll.run(req.headers['x-session-poll'] === '1', async () => {
    try {
      const path = req.url?.split('?')[0];
      const session = readCookie(req, staffCookie);
      const attempt = readCookie(req, attemptCookie);

      if (req.method === 'GET' && path === '/v1/guide-roles') {
        const {active} = await access.profile(session);
        if (!active || req.headers['x-work-scope'] !== workScope(session,active.id)) throw new AccessError(409,'assignment_changed');
        const query = new URLSearchParams(req.url?.split('?')[1]);
        const group = query.get('group') ?? '';
        const menus = await (guideMenus[active.eoFinal ? 'eo' : 'legacy'] ??= menuRoles(active.eoFinal));
        if (query.has('reviews')) {
          if (!Object.hasOwn(topics, group)) return respond(res,404,{error:'guide_not_found'});
          const temple = active.workspace === 'temple' ? await templeFor(session) : null;
          const nav = temple ? templeNav(temple.visible) : ministryMenu(active).nav;
          if (group !== 'identity' && !nav.some(g => g.id === group)) return respond(res,404,{error:'guide_not_found'});
          const workflows = [...topics[group]];
          if (['counter','gate'].includes(group)) workflows.push('Counter sale and shift');
          if (temple && cardModules[group]?.length && !workflows.includes('Module activation')) workflows.push('Module activation');
          const stages = reviewStages(group, workflows, menus, active);
          const contacts = await access.reviewContacts(session,active.id,stages,temple?.templeScope);
          if ((await access.profile(session)).active?.id !== active.id) throw new AccessError(409,'assignment_changed');
          return respond(res,200,{stages:stages.map(({workflow,index,label},i) => ({workflow,index,label,reviewers:contacts[i]}))});
        }
        const data = describeRoles(group, query.get('workflow') ?? '', menus, active);
        if (!data) return respond(res,404,{error:'guide_not_found'});
        const names = data.moduleRoles.includes(active.role) ? await access.roleNames(session, active.id, data.moduleRoles) : {};
        const workflow = query.get('workflow') ?? '';
        // Names are scoped like review contacts. A guide is never a grant of access.
        if (Object.hasOwn(topics,group) && (topics[group].includes(workflow) ||
            guideExtras[group]?.includes(workflow)) &&
            data.moduleRoles.includes(active.role)) {
          const temple = active.workspace==='temple' ? await templeFor(session) : null;
          const nav = temple ? templeNav(temple.visible) : ministryMenu(active).nav;
          if (nav.some(g=>g.id===group)) {
            const owners = await access.reviewContacts(session,active.id,data.steps.map(step=>({
              roles:step.allRoles ? [] : step.roles, permissions:step.permissions,
            })),temple?.templeScope);
            const checks=data.steps.flatMap((s,i)=>s.verifierPermission ? [{i,roles:['workflow-verifier'],permissions:[s.verifierPermission]}] : []);
            const verifiers=checks.length ? await access.reviewContacts(session,active.id,checks,temple?.templeScope) : [];
            const verification=Object.fromEntries(checks.map(({i},j)=>[i,verifiers[j][0].contacts]));
            if ((await access.profile(session)).active?.id!==active.id) throw new AccessError(409,'assignment_changed');
            const officer = workflow==='Offering' ? owners[3]?.find(r=>r.role==='executive-officer')?.contacts : undefined;
            return respond(res,200,{...data,names,owners,officer,verification});
          }
        }
        return respond(res,200,{ ...data, names });
      }
      if (req.method === 'GET' && path === '/v1/assignment-tasks') {
        const query = new URLSearchParams(req.url?.split('?')[1]).get('q') ?? '';
        return respond(res, 200, await assignmentTasks(session, req.headers['x-work-scope'], query));
      }
      if (req.method === 'GET' && path === '/') { res.writeHead(302, {location: '/staff/sign-in'}); return res.end(); }
      if (req.method === 'GET' && path === '/v1/staff-config') return respond(res, 200, { demoOtp: !!credentials && demoOtp, devShortcut: access.devShortcut(), ...(await lotusFixturePassword() ? { lotusUsernameLogin: true } : {}), fullAuth: access.available(), otp: !!credentials?.otpAvailable(), module: entryNote });
      // The Kannada font the printed reports use, so names and headings in Kannada render the same on every machine (no font needed on the device).
      if (req.method === 'GET' && (path === '/staff/fonts/NotoSansKannada-Regular.ttf' || path === '/staff/fonts/NotoSansKannada-Bold.ttf')) {
        const font = await readFile(new URL('../assets/fonts/' + path.slice('/staff/fonts/'.length), import.meta.url));
        res.writeHead(200, { 'content-type': 'font/ttf', 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' });
        return res.end(font);
      }
      if (req.method === 'GET' && (path === '/staff/sign-in' || path === '/staff/change-password' || path === '/staff/change-password.js' || path === '/staff/recover' || path === '/staff/recover.js' || path === '/staff/account' || path === '/staff/account.js' || path === '/staff/session-guard.js' || path === '/staff/sign-in.js' || path === '/staff/tokens.css' || path === '/staff/app.css' || path === '/staff/mytemple.css' || path === '/staff/quick-print.js' || path === '/staff/drawer.js' || path === '/staff/references.js' || path === '/staff/structured.js' || path === '/staff/how.js' || path === '/staff/org-chart.js' || path === '/staff/guides.js' || path === '/staff/journeys.js' || path === '/staff/workload.js' || path === '/staff/work.js' || path === '/staff/menu.js' || path === '/staff/workflows.js' || path === '/staff/palette.js' || path === '/staff/section-tabs.js' || path === '/staff/print.css' || path === '/staff/report-print.css' || path === '/staff/report-print.js' || path === '/staff/step-up.js' || path === '/staff/receipt-a4.css' || path === '/staff/receipt-a4.js' || path === '/staff/receipt-image.js' || path === '/staff/gate.js' || path === '/staff/devices.js' || path === '/staff/hospitality.js' || path === '/staff/accommodation-kn.js' || path === '/staff/deity-visits.js' || path === '/staff/heritage-import.js' || path === '/staff/media-upload.js' || path === '/staff/festival-feed.js' || path === '/staff/reports.js' || path === '/staff/staff-photo.js' || path === '/staff/prasada-counter.js')) {
        const [file, type] = path.endsWith('.js') ? [path.slice('/staff/'.length), 'text/javascript']
          : path.endsWith('.css') ? [path.slice('/staff/'.length), 'text/css'] : path === '/staff/change-password' ? ['change-password.html', 'text/html'] : path === '/staff/account' ? ['account.html', 'text/html'] : path === '/staff/recover' ? ['recover.html', 'text/html'] : ['sign-in.html', 'text/html'];
        const content = await readFile(new URL('../assets/staff/' + file, import.meta.url));
        res.writeHead(200, {
          'content-type': type + '; charset=utf-8', 'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; media-src 'self' blob: mediastream:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        });
        return res.end(content);
      }
      if (req.method === 'GET' && path?.startsWith('/staff/art/')) {
        const art = await staffImage(path.slice('/staff/art/'.length));
        if (!art) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': art.type, 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff',
          ...(art.type === 'image/svg+xml' ? { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } : {}) });
        return res.end(art.body);
      }
      // Pre-GCP batch 7 public pages (src/extra-http.ts): they look nothing up.
      if (req.method === 'GET' && path && extraPublicPage(path) !== undefined) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': publicCsp });
        return res.end(extraPublicPage(path));
      }
      if (req.method === 'GET' && hospitality && path) {
        const found = await extraPublicRead(hospitality, path, new URLSearchParams(req.url?.split('?')[1]));
        if (found === null) return respond(res, 404, { error: 'not_found' });
        if (found) { res.writeHead(200, { 'content-type': found.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...(found.type.startsWith('text/html') ? { 'content-security-policy': publicCsp } : { 'content-security-policy': "default-src 'none'; sandbox" }), ...(found.disposition ? { 'content-disposition': found.disposition } : {}) }); return res.end(found.body); }
      }
      // Devotee complaint page (module 10, public): the form and the private status check; it carries no case data.
      if (req.method === 'GET' && hospitality && /^\/temples\/[^/]+\/grievances$/.test(path ?? '')) {
        const page = await grievancePublicPage(hospitality.grievances, decodeURIComponent(path!.split('/')[2]), new URLSearchParams(req.url?.split('?')[1]).get('lang'));
        if (!page) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': publicCsp });
        return res.end(page);
      }
      // Red Team Phase 4: donation receipt verification by the private reference printed on the receipt (no donor or amount; rate limited).
      if (req.method === 'GET' && funds && path && (/^\/verify\/receipt\/[^/]+$/.test(path) || (path === '/v1/public/receipts/verify' && new URLSearchParams(req.url?.split('?')[1]).has('ref')))) {
        const ref = path === '/v1/public/receipts/verify' ? (new URLSearchParams(req.url?.split('?')[1]).get('ref') ?? '') : decodeURIComponent(path.split('/')[3]);
        const v = await funds.donations.verifyPublic(ref.slice(0, 80), req.socket?.remoteAddress ?? '');
        const status = 'limited' in v ? 429 : v.valid ? 200 : 404, headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...('limited' in v ? { 'retry-after': '60' } : {}) };
        if (path.startsWith('/v1/')) { res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify(v)); }
        res.writeHead(status, { ...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': publicCsp });
        return res.end(receiptVerifyPage(v));
      }
      if (req.method === 'GET' && hospitality && path && /^\/verify\/stay\/[^/]+$/.test(path)) {
        const v = await hospitality.accommodation.verifyPublic(decodeURIComponent(path.split('/')[3]).slice(0, 80), req.socket?.remoteAddress ?? '');
        res.writeHead('limited' in v ? 429 : v.valid ? 200 : 404, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-type': 'text/html; charset=utf-8', 'content-security-policy': publicCsp, ...('limited' in v ? { 'retry-after': '60' } : {}) });
        return res.end(stayVerifyPage(v));
      }
      if (req.method === 'GET' && hospitality && path && /^\/verify\/prasada\/[^/]+$/.test(path)) {
        const v = await hospitality.prasada.verifyPublic(decodeURIComponent(path.split('/')[3]).slice(0, 80), req.socket?.remoteAddress ?? '');
        res.writeHead('limited' in v ? 429 : v.valid ? 200 : 404, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-type': 'text/html; charset=utf-8', 'content-security-policy': publicCsp, ...('limited' in v ? { 'retry-after': '60' } : {}) });
        return res.end(couponVerifyPage(v));
      }
      // Pre-GCP batch 5 public pages: rent receipt verification (M09-03) and devotee support pages (M10). Each service evidences its reads.
      if (req.method === 'GET' && hospitality) {
        const page = await batch5PublicPage(hospitality, path ?? '', new URLSearchParams(req.url?.split('?')[1]));
        if (page) {
          res.writeHead(page.status, { 'content-type': page.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': publicCsp });
          return res.end(page.body);
        }
      }
      // Devotee SMS unsubscribe page (SH-03, public): static; the token stays in the link's fragment and is posted only on the devotee's press.
      if (req.method === 'GET' && hospitality && path === '/unsubscribe') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': publicCsp });
        return res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Stop temple messages</title>'
          + '<link rel="stylesheet" href="/public/grievance.css"></head><body><main><h1>Stop temple messages</h1><p>Press the button to stop SMS updates from this temple to your number. '
          + 'Your number will be removed from our records for these messages.</p><button type="button" data-unsubscribe>Stop messages</button><p role="status" data-unsubscribe-status></p></main>'
          + '<script src="/public/unsubscribe.js"></script></body></html>');
      }
      // The UPI QR picture for a devotee's online booking still waiting for payment (served from MyPrayer: the page loads images only from here).
      const upiQr = req.method === 'GET' && hospitality && upi?.enabled ? /^\/public\/temples\/([^/]+)\/tickets\/upi-qr\/([0-9a-f-]{36})$/.exec(path ?? '') : null;
      if (upiQr) {
        const orderId = await hospitality!.publicTickets.upiOrder(decodeURIComponent(upiQr[1] ?? ''), upiQr[2] ?? '');
        const image = orderId ? await upi!.qrImage(orderId) : null;
        if (!image) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': image.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
        return res.end(image.body);
      }
      // UPI QR pictures for the devotee's own online room/meal booking or giving request (the record id is the bearer, as on the page).
      const otherQr = req.method === 'GET' && hospitality && upi?.enabled ? /^\/public\/temples\/([^/]+)\/(stays|giving)\/upi-qr\/([0-9a-f-]{36})$/.exec(path ?? '') : null;
      if (otherQr) {
        const code = decodeURIComponent(otherQr[1] ?? ''), id = otherQr[3] ?? '';
        let image: { type: string; body: Buffer } | null = null;
        if (otherQr[2] === 'stays') image = await hospitality!.publicStays.upiImage(code, id).catch(() => null);
        else image = await hospitality!.onlineGiving.upiImage(code, id).catch(() => null);
        if (!image) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': image.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
        return res.end(image.body);
      }
      // Phase 10: public cleanliness report page and its area list (anonymous, QR-linked, English or Kannada).
      if (req.method === 'GET' && hospitality && path && /^\/(temples|v1\/public\/temples)\/[^/]+\/cleanliness(\/areas)?$/.test(path)) {
        const parts = path.split('/'), json = path.endsWith('/areas'), code = decodeURIComponent(parts[json ? parts.length - 3 : parts.length - 2]);
        const view = await hospitality.sanitationReports.areas(code);
        if (json) return respond(res, 200, view);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': publicCsp });
        return res.end(cleanlinessPage(view, new URLSearchParams(req.url?.split('?')[1]).get('lang')));
      }
      // Pre-GCP batch 6: public devotee pages (tickets, giving, stays and meals, amenity pre-booking, call-out display) and their JSON reads.
      if (req.method === 'GET' && hospitality && (path?.startsWith('/temples/') || path?.startsWith('/v1/public/temples/'))) {
        const r = await devoteePublicGet(hospitality, path!, new URLSearchParams(req.url?.split('?')[1]));
        if (r?.html) {
          res.writeHead(r.status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': publicCsp });
          return res.end(r.html);
        }
        if (r) return respond(res, r.status, r.json ?? {});
      }
      if (req.method === 'GET' && (path === '/public/grievance.js' || path === '/public/grievance.css' || path === '/public/unsubscribe.js' || path === '/public/devotee.js' || path === '/public/cleanliness.js' || path === '/public/kn.js' || path === '/public/devotee.css')) {
        const content = await readFile(new URL('../assets/public/' + path.slice('/public/'.length), import.meta.url));
        res.writeHead(200, { 'content-type': (path.endsWith('.js') ? 'text/javascript' : 'text/css') + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        return res.end(content);
      }
      // Public read surface: one temple's offerings by public registry code; only what the eligibility rule allows, only public fields.
      // Public receipt verification: only safe receipt fields. The temple form also requires the QR to belong to that temple.
      if (req.method === 'GET' && bookings && (path === '/v1/public/receipts/verify' || (path?.startsWith('/v1/public/temples/') && path.endsWith('/receipts/verify')))) {
        const qr = new URLSearchParams(req.url?.split('?')[1]).get('qr');
        const code = path === '/v1/public/receipts/verify' ? undefined : decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/receipts/verify'.length));
        return respond(res, 200, printing && qr?.startsWith('MPT1.') ? await printing.verify(qr, code) : await bookings.verify(qr, code));
      }
      // Public institutions page and data (module 19, IN-12): published cards only, no personal, financial or clinical data.
      if (req.method === 'GET' && hospitality && /^\/temples\/[^/]+\/institutions$/.test(path ?? '')) {
        const page = await institutionalPublicPage(hospitality, decodeURIComponent(path!.split('/')[2]), new URLSearchParams(req.url?.split('?')[1]).get('lang'));
        if (!page) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': publicCsp });
        return res.end(page);
      }
      if (req.method === 'GET' && hospitality && registry && path?.startsWith('/v1/public/temples/') && path.endsWith('/institutions')) {
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/institutions'.length));
        const result = /^[A-Za-z0-9-]{2,40}$/.test(code) ? await hospitality.institutional.publicView(code) : null;
        return result ? respond(res, 200, result) : respond(res, 404, { error: 'not_found' });
      }
      // Public tender notices (TW-1): published tenders of a temple, no bids, no estimate detail beyond the notice.
      if (req.method === 'GET' && hospitality && registry && path?.startsWith('/v1/public/temples/') && path.endsWith('/tenders')) {
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/tenders'.length));
        const result = /^[A-Za-z0-9-]{2,40}$/.test(code) ? await hospitality.tenders.publicView(code) : null;
        return result ? respond(res, 200, result) : respond(res, 404, { error: 'not_found' });
      }
      // Public festival page data (FE-8): published notices, shuttles and accessible routes of a live or approved festival; no contacts, no staff.
      if (req.method === 'GET' && hospitality && registry && path?.startsWith('/v1/public/temples/') && path.endsWith('/festival')) {
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/festival'.length));
        const result = /^[A-Za-z0-9-]{2,40}$/.test(code) ? await hospitality.festivalOps.publicView(code) : null;
        return result ? respond(res, 200, result) : respond(res, 404, { error: 'not_found' });
      }
      // Public amenities page data (AM-11): open points, how full (where allowed), approved fees, published routes and festival transport; no tokens, names or plates.
      if (req.method === 'GET' && hospitality && registry && path?.startsWith('/v1/public/temples/') && path.endsWith('/amenities')) {
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/amenities'.length));
        const result = /^[A-Za-z0-9-]{2,40}$/.test(code) ? await hospitality.amenityOps.publicView(code) : null;
        return result ? respond(res, 200, result) : respond(res, 404, { error: 'not_found' });
      }
      // Public read surfaces for accommodation and prasada: availability only (no booking, coupon or guest data), active modules only.
      if (req.method === 'GET' && hospitality && registry && path?.startsWith('/v1/public/temples/') && (path.endsWith('/accommodation/availability') || path.endsWith('/prasada/availability'))) {
        const rooms = path.endsWith('/accommodation/availability');
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -(rooms ? '/accommodation/availability' : '/prasada/availability').length));
        const temple = /^[A-Za-z0-9-]{2,40}$/.test(code) ? await registry.byCode(code) : null;
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const result = rooms ? await hospitality.accommodation.publicAvailability(code, q.get('from'), temple) : await hospitality.prasada.publicAvailability(code, q.get('date'), temple);
        return result ? respond(res, 200, result) : respond(res, 404, { error: 'not_found' });
      }
      if (req.method === 'GET' && slots && path?.startsWith('/v1/public/temples/') && path.endsWith('/availability')) {
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/availability'.length));
        const result = await slots.availability(code, new URLSearchParams(req.url?.split('?')[1]).get('date'));
        if (!result) return respond(res, 404, { error: 'not_found' });
        return respond(res, 200, result);
      }
      if (req.method === 'GET' && offerings && path?.startsWith('/v1/public/temples/') && path.endsWith('/offerings')) {
        const code = decodeURIComponent(path.slice('/v1/public/temples/'.length, -'/offerings'.length));
        const catalogue = await offerings.publicCatalogue(code);
        if (!catalogue) return respond(res, 404, { error: 'not_found' });
        return respond(res, 200, catalogue);
      }
      // Local test printer output (development demo only): what the test printer received for one print job of the own temple.
      if (req.method === 'GET' && printing && path?.startsWith('/v1/dev/test-printer/jobs/')) {
        const document = await printing.testPrinterOutput(session, path.slice('/v1/dev/test-printer/jobs/'.length));
        if (!document) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'" });
        return res.end(document);
      }
      // Receipt image (cleaned bytes) and the A4 receipt with photo: staff of the receipt's temple only; each read is audited; never cached.
      if (req.method === 'GET' && printing && /^\/v1\/ticketing\/receipts\/[^/]+\/image$/.test(path ?? '')) {
        const image = await printing.receiptImage(session, decodeURIComponent(path!.split('/')[4]));
        res.writeHead(200, { 'content-type': image.contentType, 'content-length': image.data.length, 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
          'content-disposition': 'inline', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox" });
        return res.end(image.data);
      }
      if (req.method === 'GET' && printing && /^\/temple\/receipts\/[^/]+\/a4$/.test(path ?? '')) {
        const document = await printing.a4Receipt(session, decodeURIComponent(path!.split('/')[3]));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
        return res.end(document);
      }
      // Legacy query URLs (before the sidebar layout) redirect to their stable paths before authorization; the target authorizes as usual.
      if (req.method === 'GET' && (path === '/temple' || path === '/ministry')) {
        const moved = legacyUrl(path, new URLSearchParams(req.url?.split('?')[1]));
        if (moved) { res.writeHead(302, { location: moved, 'cache-control': 'no-store' }); return res.end(); }
      }
      // Fund collection photos, the hundi acknowledgement and the sample certificate (raw documents; services authorize and audit each read).
      if (req.method === 'GET' && funds?.images && /^\/temple\/(donations\/receipts|hundi\/openings)\/[^/]+\/image$/.test(path ?? '')) {
        const parts = path!.split('/');
        const image = await funds.images.read(session, parts[2] === 'donations' ? 'donation' : 'hundi', decodeURIComponent(parts[4]));
        res.writeHead(200, { 'content-type': image.contentType, 'content-length': image.data.length, 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
          'content-disposition': 'inline', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox" });
        return res.end(image.data);
      }
      // Asset evidence photos (private; the service authorizes and audits each read: temple readers and the order's assignee only).
      if (req.method === 'GET' && hospitality && /^\/temple\/assets\/evidence\/[^/]+$/.test(path ?? '')) {
        const image = await hospitality.assets.readEvidence(session, decodeURIComponent(path!.split('/')[4]));
        res.writeHead(200, { 'content-type': image.contentType, 'content-length': image.body.length, 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
          'content-disposition': 'inline', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox" });
        return res.end(image.body);
      }
      // M06-02: a guest document picture, once, for the person who stated a reason (the service authorizes, checks the grant and audits).
      if (req.method === 'GET' && hospitality && /^\/temple\/devotee\/guest-documents\/[^/]+\/image$/.test(path ?? '')) {
        const image = await hospitality.guestDocuments.image(session, decodeURIComponent(path!.split('/')[4]), new URLSearchParams(req.url?.split('?')[1]).get('grant'));
        res.writeHead(200, { 'content-type': image.contentType, 'content-length': image.body.length, 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
          'content-disposition': 'inline', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox", 'referrer-policy': 'no-referrer' });
        return res.end(image.body);
      }
      // Sanitation evidence photos (private; the service authorizes and audits each read: temple readers, the round's cleaner, the action owner).
      if (req.method === 'GET' && hospitality && /^\/temple\/sanitation\/evidence\/[^/]+$/.test(path ?? '')) {
        const image = await hospitality.sanitation.readEvidence(session, decodeURIComponent(path!.split('/')[4]));
        res.writeHead(200, { 'content-type': image.contentType, 'content-length': image.body.length, 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
          'content-disposition': 'inline', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox" });
        return res.end(image.body);
      }
      if (req.method === 'GET' && funds && /^\/temple\/hundi\/openings\/[^/]+\/acknowledgement$/.test(path ?? '')) {
        const download = new URLSearchParams(req.url?.split('?')[1]).get('download') === '1';
        const ack = await funds.hundi.acknowledgement(session, decodeURIComponent(path!.split('/')[4]), download ? 'download' : 'print');
        const temple = registry ? await registry.settings(ack.opening.institution).catch(() => null) : null;
        const document = acknowledgementPage(ack.opening, temple?.name ?? ack.opening.institution, temple?.registryCode ?? ack.opening.institution, ack.valuables, ack.printedBy, ack.printedAt, !download, download);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
          ...(download ? { 'content-disposition': `attachment; filename="hundi-acknowledgement-${(ack.opening.acknowledgementNumber ?? ack.opening.number).replace(/[^A-Za-z0-9-]+/g, '-')}.html"` } : {}),
          'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
        return res.end(document);
      }
      if (req.method === 'GET' && funds?.certificates && /^\/temple\/donations\/certificates\/[^/]+\/print$/.test(path ?? '')) {
        try {
          const printable = await funds.certificates.printable(session, decodeURIComponent(path!.split('/')[4]));
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
          return res.end(certificatePrintPage(printable));
        } catch (error) {
          if (!(error instanceof AccessError) || error.message !== 'certificate_not_issued') throw error;
          return html(res, '<!doctype html><html lang="en"><meta charset="utf-8"><title>Certificate unavailable</title><main><h1>Certificate unavailable for printing</h1><p>Only an issued certificate can be printed. Open the certificate list to check its current status.</p><a href="/temple/donations/certificates">Back to certificates</a></main></html>', 409);
        }
      }
      if (req.method === 'GET' && (path === '/temple' || path?.startsWith('/temple/'))) {
        const t = await templeFor(session);
        const { active, caps, name } = t;
        const query = new URLSearchParams(req.url?.split('?')[1]);
        const current = req.url ?? path;
        const [, , a, b, c, d, e] = path.split('/');
        const notFound = () => respond(res, 404, { error: 'not_found' });
        const view = { registryCode: t.registryCode, workScope: workScope(session, active.id) };
        if (a === 'workload' && !b) {
          if (req.headers['x-work-scope'] !== view.workScope) return respond(res, 409, { error: 'assignment_changed' });
          const nav = templeNav(t.visible);
          const has = (p: string) => active.permissions.includes(p);
          if (hospitality && (has('registry.module.request') || has('temple.operations.read')) && !nav.some(g => g.id === 'activation'))
            nav.push({ id: 'activation', label: 'Module activation', href: '/temple/modules', icon: 'modules' });
          // Enrollment is an individual lookup. Operators have no staff list or approval queue.
          if (caps.staff && !has('photo.enroll')) nav.push({ id: 'staff', label: 'Staff access', href: '/temple/staff', icon: 'people' });
          if (seesProcurement(t)) nav.push(procurementPlace);
          const keys = new Set(nav.flatMap(g => g.id === 'procurement' ? ['procurement'] : cardModules[g.id] ?? []));
          const board = workload(nav, await readinessFor(session, active.institution, [...keys], !query.has('approvals')), active.role, query.has('approvals'));
          const { read } = board;
          if (hospitality) templeWork(read, hospitality, session, active.permissions);
          if (ticketing) read('/temple/catalogue', async (add, notify) => {
            const v = await ticketing.catalogueWork(session);
            for (const t of v.decisions) notify('Approve the ₹' + (t.amountMinor / 100).toFixed(2) + ' price' + (t.itemName ? ' for ' + t.itemName : ''), approvalLink(itemUrl(t.itemId), t.id), undefined,
              { status: 'Needs your decision', action: 'Review the price', detail: 'Check the amount, the start date and the reason before you approve.' });
            for (const i of v.settings) notify('Approve the setting change for ' + i.name, approvalLink(itemUrl(i.id), i.id), undefined,
              { status: 'Needs your decision', action: 'Review the setting', detail: 'Check the change and its reason before you approve.' });
            add(v.settings.length, 'Setting changes for review', 'due', 'Open catalogue');
            add(v.review, 'Tariffs for review', 'due', 'Open catalogue');
            add(v.other, 'Tariffs awaiting another approver', 'info');
            add(v.items, 'Catalogue items', 'info');
          }, has('tariff.approve'));
          read('/temple/counter', async add => {
            if (!slots || !has('ticket.issue')) return;
            const v = await slots.counterBoard(session);
            add(v.holds.filter(h => h.mine && !h.expired).length, 'Your pending sales', 'urgent', 'Resume sale');
            add(v.slots.filter(s => s.remaining > 0).length, 'Slots with places today', 'info', 'Open counter', '/temple/counter#open-slots');
            if (v.reason) add(0, v.reason, 'info', 'Check slots', '/temple/counter#open-slots', true);
          });
          if (hospitality) read('/temple/counter/tills', async (add, notify) => {
            const v = await hospitality.tills.day(session, {});
            if (active.role === 'cashier' && active.station && has('ticket.issue')) {
              const check = await hospitality.tills.cashTill(active.institution, active.station, v.personId, new Date());
              const stale = v.tills.some(t => t.cashier.personId === v.personId && t.open && t.stale);
              board.setOpening(counterOpening(check, stale, active.station));
            }
            const pairs = v.canIssue ? await access.tillCashiers(session) : null;
            for (const r of v.requests) {
              const p = pairs?.find(x => x.station === r.counter && x.person === r.person);
              if (p) notify('Review opening cash · ' + (p.name || 'Cashier') + ' · ' + r.counter.replace(/^syn-counter-0*(\d+)$/i,'Counter $1'),
                '/temple/counter/tills?request=' + r.id + '#opening-cash');
            }
            if (active.role === 'ticketing-supervisor' && v.canIssue && !query.has('approvals')) {
              const available = pairs?.filter(p => !v.tills.some(t => t.open && (t.counter === p.station || t.cashier.personId === p.person)));
              const disputed = v.tills.some(t => t.status === 'float_disputed');
              const issued = v.tills.some(t => t.status === 'issued');
              const [title,detail] = disputed ? ['Check the starting cash','The cashier counted a different amount. Recount together before issuing cash again.']
                : available?.length ? ['Give starting cash','Confirm the counter and cashier. The cashier must count and accept the money before taking cash payments.']
                : issued ? ['Waiting for the cashier','Ask the cashier to count and accept the starting cash before taking payments.']
                : !pairs?.length ? ['No cashier assigned','Ask the Access Administrator to check the cashier’s approved counter assignment.']
                : ['Check today’s cash tills','Check open tills and receive cash when a cashier closes their shift.'];
              board.setOpening({role:active.role,title,detail,href:'/temple/counter/tills'});
            }
            add(v.tills.filter(t => t.open && !t.stale && t.cashier.personId === v.personId && t.counter === active.station && t.status === 'issued').length, 'Opening cash to accept', 'due', 'Check till');
            const mine = v.tills.filter(t => !t.stale && t.cashier.personId === v.personId && t.counter === active.station);
            add(mine.filter(t => t.status === 'open').length, 'Count your cash and submit the closing amount', 'closing', 'Close my till');
            add(mine.filter(t => t.status === 'closing').length, 'Your count is submitted. Ask the supervisor to receive the cash', 'closing', 'Check handover');
            add(mine.filter(t => t.status === 'float_disputed').length, 'Starting cash did not match. Contact the E-ticket administrator', 'urgent', 'Check till');
            if (v.canDecide) for (const t of v.tills) if (t.canReview)
              notify('Till difference · ' + t.number, approvalLink('/temple/counter/tills',t.id));
            if (v.canDecide && v.exceptions) add(v.tills.filter(t=>t.canReview).length, 'Till differences awaiting review', 'due', 'Review tills');
            add(v.tills.filter(t => t.canReceive).length, 'Cash handovers awaiting your count', 'due', 'Review handovers');
            add(v.tills.filter(t => t.open && t.stale).length, 'Overdue tills', 'urgent');
            add(v.tills.filter(t => t.open && !t.stale).length, 'Open tills', 'info');
          }, has('adjustment.approve') || has('staff.session.end'));
          if (printing) read('/temple/reprints', async (add, notify) => {
            const v = await printing.reprintQueue(session);
            if (has('ticket.reprint.approve')) for (const r of v.pending) if (!r.waitingFor)
              notify('Ticket reprint · ' + r.ticketNumber, approvalLink('/temple/reprints',r.id));
            add(v.pending.filter(r => !r.waitingFor).length, 'Reprints for review', 'due', 'Review');
            add(v.pending.filter(r => r.waitingFor && r.requestedBy !== v.personId).length, 'Reprints waiting for another reviewer', 'info');
            add(v.pending.filter(r => r.requestedBy === v.personId).length, 'Your pending reprints', 'info');
          }, has('ticket.reprint.approve'));
          if (admission) {
            read('/temple/gate', async add => add((await admission.gateView(session)).scans.length, 'Recent scans', 'info', 'Open gate'));
            read('/temple/gate/exceptions', async (add, notify) => {
              const v = await admission.exceptionQueue(session);
              const now = new Date().toISOString();
              const pending = v.exceptions.filter(r => r.status === 'pending' && r.expiresAt > now);
              const review = pending.filter(r => v.canApprove && !r.waitingFor).length;
              for (const r of pending) if (v.canApprove && !r.waitingFor)
                notify('Gate exception · ' + r.ticketNumber, approvalLink('/temple/gate/exceptions',r.id));
              add(review, 'Gate exceptions for review', 'urgent', 'Review');
              add(pending.length - review, 'Gate exceptions awaiting another approver', 'info');
            }, has('admission.exception.approve'));
          }
          if (refunds) {
            read('/temple/refunds', async (add, notify) => {
              const v = await refunds.queue(session);
              const pending = v.refunds.filter(r => r.status === 'pending');
              const review = pending.filter(r => v.canApprove && !r.waitingFor).length;
              for (const r of pending) if (v.canApprove && !r.waitingFor)
                notify('Refund · ₹' + (r.amountMinor / 100).toFixed(2), approvalLink('/temple/refunds',r.id));
              add(review, 'Refunds for review', 'due', 'Review');
              add(pending.length - review, 'Refunds awaiting another approver', 'info');
            }, has('refund.approve'));
            read('/temple/finance', async add => {
              const v = await refunds.reconcile(session, {});
              add(v.exceptions.unfulfilledNotRefunded.length, 'Unfulfilled sales without refund', 'urgent');
              add(v.exceptions.refundsOpen.length, 'Open refunds');
            });
          }
          if (funds) {
            read('/temple/donations', async add => add((await funds.donations.counterView(session, null)).receipts.length, 'Receipts today', 'info'));
            read('/temple/donations/reconcile', async (add, notify) => {
              const v = await funds.donations.reconciliation(session, {});
              add(v.unremitted.length, 'Unremitted donations');
              // A bank deposit that does not match its receipts waits for someone other than the person who recorded it (adjustment.approve).
              const review = v.canReview ? v.remittances.filter(r => r.status === 'variance_review' && r.createdBy !== v.personId) : [];
              for (const r of review) notify('Bank deposit difference · ' + r.reference, approvalLink('/temple/donations/remittances/' + encodeURIComponent(r.id), r.id));
              add(review.length, 'Deposits to decide', 'due', 'Review');
            }, has('adjustment.approve'));
            const { corrections, valuables } = funds;
            if (corrections) read('/temple/donations/corrections', async (add, notify) => {
              const v = await corrections.list(session);
              for (const r of v.corrections) if (r.pending && r.canDecide && decisionReady(r,v.personId))
                notify('Donation correction', approvalLink('/temple/donations/corrections',r.id));
              add(v.corrections.filter(r => r.pending && r.canDecide).length, 'Corrections for review');
              add(v.corrections.filter(r => r.pending && !r.canDecide).length, 'Corrections awaiting another approver', 'info');
            }, has('adjustment.approve'));
            if (funds.heads) { const heads = funds.heads; read('/temple/donations/funds', async (add, notify) => {
              const waiting = await heads.waiting(session);
              for (const r of waiting) notify('Fund change', approvalLink('/temple/donations/funds', r.id));
              add(waiting.length, 'Fund changes for your approval');
            }, true); }
            if (funds.certificates) { const certificates = funds.certificates; read('/temple/donations/certificates', async (add, notify) => {
              const v = await certificates.list(session);
              const waiting = v.certificates.filter(c => c.status === 'requested' && c.canDecide);
              for (const c of waiting) notify('Tax certificate · ' + (c.receiptNumber ?? 'receipt'), approvalLink('/temple/donations/certificates', c.id));
              add(waiting.length, 'Certificates to decide', 'due', 'Review');
            }, has('adjustment.approve')); }
            if (valuables) read('/temple/hundi/valuables', async (add, notify) => {
              const v = await valuables.register(session);
              add(v.items.filter(i => i.verificationDue).length, 'Valuables due for verification');
              const disposals = v.items.filter(i => i.disposalToDecide);
              for (const i of disposals) notify('Valuable to dispose of · ' + (i.registerNumber ?? i.description ?? 'item'), approvalLink('/temple/hundi/valuables/' + encodeURIComponent(i.id), i.id));
              add(disposals.length, 'Valuables awaiting a disposal decision', 'due', 'Review');
            }, has('adjustment.approve'));
            if (funds.schedule) { const sch = funds.schedule; read('/temple/hundi', async (add, notify) => {
              const waiting = await sch.waitingForEo(session);
              for (const r of waiting) notify('Hundi schedule or banking deadline', approvalLink('/temple/hundi', r.id));
              add(waiting.length, 'Hundi schedule changes for your approval');
              const v = await sch.view(session);
              add(v.rows.filter(r => r.status.state === 'overdue').length, 'Hundi boxes overdue for opening', 'due', 'Review');
              add(v.rows.filter(r => r.status.state === 'due').length, 'Hundi boxes due for opening today');
            }, has('adjustment.approve')); }
            read('/temple/hundi', async (add, notify) => {
              const v = await funds.hundi.overview(session);
              for (const x of v.toReview) notify((x.kind === 'seal_discrepancy' ? 'Hundi seal problem · ' : x.kind === 'witness_dispute' ? 'Hundi count disputed · ' : 'Hundi deposit difference · ') + x.number,
                approvalLink('/temple/hundi/openings/' + encodeURIComponent(x.opening), x.exception));
              add(v.toReview.length, 'Hundi counts needing a decision', 'due', 'Review');
              add(v.openings.filter(o => o.status === 'awaiting_witness').length, 'Hundi counts awaiting witness');
              add(v.openings.filter(o => o.status === 'ready').length, 'Hundi counts ready to finalise');
              add(v.openings.filter(o => o.status === 'counting').length, 'Hundi counts in progress');
            }, has('adjustment.approve'));
          }
          if (deviceAdmin) read('/temple/counters', async add => add((await deviceAdmin.overview(session)).counters.filter(c => c.status === 'active' && !c.staff.length).length, 'Counters without a worker'));
          if (policies) read('/temple/policies', async (add, notify) => {
            const v = await policies.view(session);
            const pending = v.versions.filter(r => r.status === 'proposed');
            const review = pending.filter(r => v.canApprove && r.proposedBy !== v.personId).length;
            for (const r of pending) if (v.canApprove && r.proposedBy !== v.personId && decisionReady(r,v.personId))
              notify('Policy proposal', approvalLink('/temple/policies',r.id));
            add(review, 'Policy proposals for review');
            add(pending.length - review, 'Policies awaiting another approver', 'info');
          }, has('policy.approve'));
          if (caps.users) read('/temple/users', async add => {
            const users = await access.usersAndRoles(session);
            add(users.filter(u=>u.roles.some(r=>r.status==='Active')).length, 'Active users at this temple', 'info', 'View users', '/temple/users');
          });
          if (hospitality && caps.verification) read('/temple/verification',async add=>{
            const rows=await verificationRows(session);
            add(rows.filter(r=>r.canVerify).length,'Shared requests to verify','due','Verify requests');
            add(rows.filter(r=>!r.canVerify).length,'Awaiting verification','info','Track requests');
          });
          if (upiSetup) read('/temple/upi-setup', async (add, notify) => {
            const v = await upiSetup.view(session);
            if (v.pending && v.can.approve && v.pending.proposedBy !== v.me) notify('UPI payment set-up', '/temple/upi-setup', 1, { status: 'Needs your decision', action: 'Review the set-up' });
            if (v.pending && v.can.approve && v.pending.proposedBy !== v.me) add(1, 'UPI set-up awaiting your approval', 'due', 'Review UPI set-up', '/temple/upi-setup');
            if (!v.active && !v.pending && v.can.propose && !v.production) add(1, 'UPI payments are not set up for this temple', 'info', 'Set up UPI', '/temple/upi-setup');
            if (v.active && !v.active.test?.ok && (v.can.propose || v.can.approve)) add(1, 'UPI account approved but not tested', 'info', 'Test connection', '/temple/upi-setup');
          }, has('policy.approve'));
          if (!has('photo.enroll')) read('/temple/staff', async (add, notify) => {
            const v = await access.rosterView(session);
            const others = v.requests.filter(r => r.proposedBy !== v.self.person);
            if (v.caps.approve) for (const r of others)
              if (['confirmed','exception'].includes(r.state) && r.confirmedBy !== v.self.person && r.subject !== v.self.person)
                notify('Staff access · ' + (v.recruits?.find(x => x.accountId === r.subjectAccountId)?.name ?? r.subject), approvalLink('/temple/staff',r.id));
            if (v.caps.confirm) add(others.filter(r => r.state === 'proposed').length, 'Roster requests to confirm', 'due', 'Confirm requests', '/temple/staff#roster-requests');
            if (v.caps.approve) add(others.filter(r => ['confirmed','exception'].includes(r.state) && r.confirmedBy !== v.self.person).length, 'Pending user approvals', 'due', 'Review assignments', '/temple/staff#roster-requests');
            add(v.requests.filter(r => r.proposedBy === v.self.person && ['proposed','confirmed','exception','ministry'].includes(r.state)).length, 'Your pending roster requests', 'info', 'Track requests', '/temple/staff#roster-requests');
            add(v.staff.length, 'Visible staff assignments', 'info', 'View staff', '/temple/staff#staff-list');
          }, has('staff.assignment.approve'));
          // The Executive Officer's desk leads with the "Open e-ticketing" path until the module is on (src/eticket-path.ts).
          let extra: Record<string, unknown> = {};
          if (registry && t.templeScope && ((holdsRole(active, 'executive-officer') && has('registry.module.request')) || ((holdsRole(active, 'ticketing-supervisor') || holdsRole(active, 'ticketing-administrator')) && has('tariff.propose'))) && !query.has('approvals')) {
            try {
              const { temple, changes } = await registry.temple(session, active.institution);
              if ((legacyStates[temple.ticketing.state] ?? temple.ticketing.state) !== 'active') {
                const [people, staff] = await Promise.all([ticketingPeople(session, t.templeScope), access.roleCounts(session).catch(() => null)]);
                const request = hospitality ? await hospitality.moduleCatalogue.latestRequest(active.institution, 'ticketing').catch(() => null) : null;
                const step = pathStep(ticketingStops(temple, changes, { role: active.role, eoFinal: active.eoFinal }, staff, request), people);
                // The supervisor's own stop names the Executive Officer, who approves each price.
                const eo = people['executive-officer']?.find(p => !p.you);
                if (!step.person && !holdsRole(active, 'executive-officer') && eo) step.person = { name: eo.name, role: 'Executive Officer', phone: eo.phone, phoneText: phoneText(eo.phone) };
                extra = { path: step };
              }
            } catch { /* the desk falls back to the module's setup entry */ }
          }
          // Cleaning staff, crews and the sanitation supervisor: the desk leads with their own next cleaning step (a fix, a round to clean,
          // an inspection, a late round, or getting started), with the person who acts next (src/sanitation-guide.ts). Leaders keep their plan.
          if (hospitality && caps.sanitation && !extra.path && !query.has('approvals') && ['cleaning-attendant', 'sanitation-supervisor', 'works-contractor'].includes(active.role)) {
            try {
              const [v, people] = await Promise.all([hospitality.sanitation.overview(session), sanitationPeopleFor(session, active)]);
              const step = sanitationDeskStep(v, people, { round: sanitationRoundUrl, action: sanitationActionUrl, home: '/temple/sanitation' });
              if (step) extra = { ...extra, path: step };
            } catch { /* the desk shows the role's usual plan */ }
          }
          return await sendWork(res, session, active.id, board, query.has('approvals'), extra);
        }
        // Module readiness: until a module is open its pages show only its milestones (setup mode, ?setup=1, shows the page for setup work);
        // once open, one line at the top says so (?milestones=1 shows the full list).
        const gated = a ? moduleForPath(path) : null;
        const readiness = gated ? (await readinessFor(session, active.institution, [gated], false)).get(gated) : undefined;
        const manager = a && hospitality ? await hospitality.staffing.myReportingContact(session).catch(() => undefined) : undefined;
        const contact = manager ?? t.identity?.contact;
        const orderContact = a === 'governance' && caps.governance && t.templeScope && holdsRole(active, 'executive-officer')
          ? await access.courtOrderContact(session, t.templeScope).catch(() => undefined) : undefined;
        if (readiness) readiness.contact = contact;
        // Every other module that opens through a Ministry decision: the "Open a module" path for every role at the temple (src/module-path.ts).
        const modulePath = readiness && readiness.module !== 'ticketing' && !readiness.open && t.templeScope
          ? await modulePeople(session, t.templeScope, readiness.milestones.flatMap(m => m.roles)).catch(() => null) : null;
        // People for the e-ticketing guides (src/eticket-pages.ts): read-only roster lookups; an unavailable directory leaves the cards empty.
        const ticketPeople = async (): Promise<People> => t.templeScope ? ticketingPeople(session, t.templeScope).catch(() => ({})) : {};
        // Active counters, for the setup guides of a viewer who manages devices (with none, they register one first). Unknown on a failed read.
        const counterCount = async () => deviceAdmin && active.permissions.includes('device.manage') ? (await deviceAdmin.counts(active.institution).catch(() => null))?.counters : undefined;
        // Every page in the viewer's menu, so a link to a page they cannot open (a dead end) is left out or pointed at this page.
        const navReach = () => new Set(templeNav(t.visible).flatMap(g => [g.href, ...(g.links ?? []).map(l => l.href)]).filter((x): x is string => !!x));
        const page = (panel: Panel, drawerPanel?: Panel, scripts?: string[]) => {
          const help = contact ? 'Contact ' + contact + ' first. Share the task and the message you see.' :
            (holdsRole(active, 'executive-officer')
              ? 'For service setup, check the module milestones. For staff access, ask your access administrator to verify the assignment.'
              : 'Ask your temple access administrator to confirm the supervisor for this assignment. Share the task name and temple.');
          let main = panel.page(help, orientation(current, active)), heading = panel.options.title;
          if (readiness) {
            // The hundi counter cannot open the donations page, so the hundi pages lead to their own.
            // A viewer whose menu lacks the module's first page (the gate keeper, for e-tickets) sees the milestones on this page instead.
            const first = path.startsWith('/temple/hundi') ? '/temple/hundi' : moduleHome[readiness.module] ?? path;
            // E-tickets and Staff & Governance; Donations keeps its recorded links (its role contract) until Shashi approves the same fix there.
            const home = !['ticketing', 'governance', 'accommodation'].includes(readiness.module) || first === path || navReach().has(first) ? first : path;
            // Choosing which tickets each counter sells is setup work done before switch-on (the setup guides link straight to it), so that page
            // is never replaced by the milestone list.
            const setupPage = path === '/temple/counter/tickets';
            if ((!readiness.open && query.get('setup') !== '1' && !setupPage) || query.get('milestones') === '1') {
              const milestones = milestonesPanel(readiness, name, active.role, home + '?setup=1');
              main = milestones.page(); heading = milestones.options.title;
              // E-ticketing, seen by the Executive Officer: the "Open e-ticketing" path leads; the milestone table stays under "More details".
              if (modulePath && !readiness.open && query.get('milestones') !== '1') {
                const stops = readinessStops(readiness, { role: active.role, eoFinal: active.eoFinal }, { setupHref: home + '?setup=1' });
                const eo = modulePath['executive-officer']?.find(p => !p.you);
                const forms = active.permissions.includes('registry.module.request') ? { request: moduleRequestForm(readiness.module, readiness.label, requestKeyFor('mr')) } : {} as Record<string, string>;
                const body = modulePathCard(stops, modulePath, { label: readiness.label, forms, rules: rulesLine(readiness), escalate: eo ? { ...eo, role: 'executive-officer' } : undefined,
                  more: milestonesBody(readiness, active.role, home + '?setup=1'), moreLabel: 'More details: every step and who acts' });
                const pathPanel = buildPanel({ id: 'page-title', title: readiness.label, subtitle: name + ' · not open yet', status: '<span class="chip chip-warn">Not open yet</span>', close: '/temple', back: '/temple', backLabel: 'Overview', body });
                main = pathPanel.page(); heading = pathPanel.options.title;
              }
              if (orderContact) main += '<p class="note">Once Staff and governance is active, send court orders to the Ministry’s Department secretariat · <strong data-order-contact>' + escapeHtml(orderContact) + '</strong>.</p>';
            } else main = readinessLine(readiness, readiness.open ? home + '?milestones=1' : home) + main;
          }
          // Every e-ticket page takes the approved mockup look (assets/staff/mytemple.css, [data-et-page]).
          if (/^\/temple\/(catalogue|slots|counter|counters|devices|reprints|gate|refunds|policies|settings|finance)(\/|$)/.test(path)) main = '<span data-et-page hidden></span>' + main;
          return html(res, templeShell(active, t.visible, name, current, heading, main, { registryCode: t.registryCode, workScope: view.workScope, drawer: drawerPanel?.drawer(help), scripts }));
        };
        if (a==='verification' && !b && caps.verification && hospitality) {
          const rows=await verificationRows(session);
          const kinds=[...new Set(rows.filter(r=>!r.canVerify).map(r=>r.kind))];
          const groups=await access.reviewContacts(session,active.id,kinds.map(kind=>({
            roles:['workflow-verifier'],permissions:['verify.'+kind]
          })),t.templeScope);
          const contacts=new Map(kinds.map((kind,i)=>[kind,groups[i][0].contacts.map(c=>[c.name,c.login].filter(Boolean).join(' · '))]));
          if ((await access.profile(session)).active?.id!==active.id) throw new AccessError(409,'assignment_changed');
          return page(guided(verificationPage(name,rows,contacts), verificationGuide(rows.filter(r=>r.canVerify).length, rows.filter(r=>!r.canVerify).length), await ticketPeople()));
        }
        if (!a && ['guides','services'].includes(query.get('desk') ?? ''))
          return html(res, templeShell(active, t.visible, name, current, 'Services', '', view));
        if (!a) {
          // The E-ticket administrator's Today (mockup F01): counters, tickets on sale and who does what. Same data the e-ticket pages read.
          if (active.role === 'ticketing-administrator' && !query.get('q') && !query.get('desk') && ticketing && slots && deviceAdmin && t.templeScope) {
            const [entries, ov, workers, people] = await Promise.all([ticketing.catalogue(session).catch(() => []), deviceAdmin.overview(session).catch(() => null),
              access.counterWorkers(session).catch(() => []), ticketPeople()]);
            const date = ticketing.today();
            const eligible = offerings ? new Map((await offerings.eligibility(active.institution, entries).catch(() => [])).map(x => [x.item.id, x])) : new Map();
            const tickets = await Promise.all(entries.map(async listed => {
              const item = (await ticketing.catalogue(session, listed.id).catch(() => []))[0] ?? listed;
              const list = await slots.slotsFor(session, item.id).then(r => r.slots).catch(() => []);
              const next = list.filter(sl => sl.status === 'open' && sl.date >= date).sort((x, y) => x.date.localeCompare(y.date))[0];
              const current = item.tariffs.find(x => x.id === item.effectiveTariffId) ?? eligible.get(item.id)?.tariff ?? undefined, asked = item.tariffs.find(x => !x.approval);
              return { id: item.id, name: item.name, price: current?.amountMinor, asked: asked?.amountMinor, nextDay: next?.date, onSale: !!next && next.date === date, review: item.review?.status ?? 'draft' };
            }));
            const counters = (ov?.counters ?? []).filter(c => c.status === 'active').map(c => ({ name: c.name, printers: c.printers.length,
              workers: workers.filter(w => w.station === c.id).map(w => w.name) }));
            const named = (role: string) => people[role]?.find(p => !p.you)?.name;
            const me = people['ticketing-administrator']?.find(p => p.you)?.name ?? t.identity?.name;
            const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
            const body = eticketTodayPage({ first: me?.split(' ')[0], date, tickets, counters, openToday: tickets.some(x => x.onSale), eo: named('executive-officer'), dc: named('deputy-commissioner') }, hour);
            return html(res, templeShell(active, t.visible, name, current, 'Today', body, view));
          }
          const search = query.get('q') ?? '';
          const today = search.trim() ? null : await templeToday(session, t);
          const ready = today?.ready ?? await readinessFor(session, active.institution, [...new Set(Object.values(cardModules).flat())], false);
          const focus = today ? recommend(templeNav(t.visible), today.waiting, ready, active.role, active.permissions, cardModules) : undefined;
          const status = Object.fromEntries(Object.entries(cardModules).map(([card, modules]) => {
            const known = modules.map(m => ready.get(m)).filter(r => !!r);
            return [card, { open: known.filter(r => r.open).length, total: known.length }];
          }));
          // The welcome card names the counter like the top bar does, never by its generated id.
          const ownCounter = active.station && deviceAdmin ? await deviceAdmin.ownCounterName(session).catch(() => null) : null;
          // RT1-D6: a new Executive Officer with nothing open yet is told what she looks after, her authority, who approves, and what to do first.
          let firstDay = '';
          if (active.role === 'executive-officer' && !search.trim() && registry && [...ready.values()].length && ![...ready.values()].some(r => r.open)) {
            const rec = await registry.temple(session, active.institution).catch(() => null);
            const order = rec?.changes.find(c => c.kind === 'officer' && c.status === 'approved')?.decision?.order;
            const dc = await access.soleOfficer(session, rec?.temple.stateScope ?? '', active.jurisdiction).catch(() => null);
            firstDay = eoFirstDay({ person: t.identity?.name, templeName: rec?.temple.name ?? name, templeId: rec?.temple.temple_id ?? active.institution, district: active.jurisdiction,
              registryCode: rec?.temple.registryCode, ...(dc ? { dc: { name: dc.name, ...(dc.phone ? { phone: dc.phone } : {}) } } : {}), ...(order ? { order } : {}), closed: [...ready.values()].length });
          }
          const overview = templeOverview(ownCounter ? { ...active, station: stationLabel(ownCounter) } : active, t.visible, name, search, status, ready, focus, t.identity?.name, today?.work, query.get('desk') === 'tasks');
          return html(res, templeShell(active, t.visible, name, current, 'Overview', firstDay ? overview.replace('<div class="overview temple-overview today"', firstDay + '<div class="overview temple-overview today"') : overview, view));
        }
        // E-ticketing pages: the services authorize first (403 without the permission), then the page needs the tariff area (404), as before.
        if (a === 'catalogue' && !e) {
          if (!ticketing) return notFound();
          const view = !b ? 'catalogue' : b === 'new' && !c ? 'new' : b === 'statewide' && !c ? 'statewide' : b === 'items' && c && !d ? 'catalogue' : b === 'items' && c && d === 'slots' ? 'slots' : null;
          if (!view) return notFound();
          const itemId = b === 'items' ? decodeURIComponent(c) : null;
          if (view === 'slots') {
            if (!slots || !registry) return notFound();
            const temple = await registry.settings(active.institution);
            const { item, slots: list, now, through } = await slots.slotsFor(session, itemId ?? '');
            if (!t.groups.has('tariff')) return notFound();
            const writable = !ticketingRefusal(temple, item.kind);
            const canCreate = (active.permissions.includes('slot.configure') || active.permissions.includes('ticket.slot.configure')) && writable;
            const viewer: CatalogueViewer = { role: active.role, eoFinal: active.eoFinal, propose: active.permissions.includes('tariff.propose'), approve: () => false, submit: false, manageDevices: active.permissions.includes('device.manage'), counters: await counterCount() };
            return page(guided(slotsDrawer(item, list, active.permissions, writable, now, through), slotsGuide(item.name, list.length, canCreate, writable, viewer), await ticketPeople()));
          }
          const entries = await ticketing.catalogue(session, itemId ?? undefined);
          const settings = registry ? await registry.settings(active.institution) : null;
          const item = itemId ? entries[0] : undefined;
          let team;
          if (item && offerings) {
            const [officer, ministry, supervisor] = await access.reviewContacts(session,active.id,[
              {roles:['executive-officer'],permissions:['catalogue.offering.submit']},
              {roles:['catalogue-reviewer'],permissions:['catalogue.offering.review'],
                initiator:item.review?.status==='submitted' ? item.review.history.findLast(entry=>entry.action==='submit')?.by : undefined},
              {roles:['ticketing-administrator','ticketing-supervisor'],permissions:['ticket.slot.configure']},
            ],t.templeScope);
            const list = slots && registry && active.permissions.includes('tariff.read') ?
              await quietly(()=>slots.slotsFor(session,item.id)) : null;
            team = {eoFinal:active.eoFinal,me:(await access.activeActor(session)).personId,supervisor:supervisor[0].contacts,officer:officer[0].contacts,ministry:ministry[0].contacts,openSlots:list?.slots.filter(s=>s.status==='open').length};
          }
          const extras = offerings ? {
            team,
            eligibility: new Map((await offerings.eligibility(active.institution, entries)).map(x => [x.item.id, x])),
            definitions: view === 'statewide' ? await offerings.definitionsFor(session) : [],
          } : undefined;
          const today = ticketing.today();
          const pending = entries[0]?.tariffs.filter(t => !t.approval && t.effectiveOn >= today) ?? [];
          const reviewers = pending.length ? await access.tariffReviewers(session,active.id,pending) : undefined;
          const rendered = ticketingDrawer(name, active.permissions, entries, view, itemId, settings?.ticketing ?? null, !!registry, extras, today, reviewers);
          if (!rendered || !t.groups.has('tariff')) return notFound();
          // The guide repeats what the drawer already decided (which forms it rendered); it never widens a permission.
          const viewer: CatalogueViewer = { role: active.role, eoFinal: active.eoFinal, propose: active.permissions.includes('tariff.propose'),
            approve: (tr) => tr.workflowCheck?.state !== 'waiting' && (reviewers?.get(tr.id)?.canApprove ?? active.permissions.includes('tariff.approve')),
            submit: active.permissions.includes('catalogue.offering.submit'), manageDevices: active.permissions.includes('device.manage'), counters: await counterCount() };
          const moduleOpen = !registry || !ticketingRefusal(settings && { ticketing: settings.ticketing });
          const stateOf = (entry: typeof entries[number], openSlots?: number) => itemState(entry, today, extras?.eligibility.get(entry.id), openSlots);
          let guide = null;
          if (view === 'new') guide = newItemGuide(viewer);
          else if (view === 'catalogue' && !item) {
            // Open slots per item, so the list knows which items still need slots (read the same way as on the item page).
            const open = slots && registry && active.permissions.includes('tariff.read')
              ? await Promise.all(entries.map(x => quietly(() => slots.slotsFor(session, x.id)).then(l => l?.slots.filter(s => s.status === 'open').length)))
              : entries.map(() => undefined);
            // The list loads no price history, so a price that waits for this viewer's decision comes from the same read the desk's "Tariffs for review" uses.
            const decide = new Map((await quietly(() => ticketing.catalogueWork(session)))?.decisions.map(d => [d.itemId, d]) ?? []);
            const states = entries.map((x, i) => { const st = stateOf(x, open[i]), d = decide.get(x.id);
              return d && !st.pending ? { ...st, pending: { id: d.id, itemId: d.itemId, amountMinor: d.amountMinor, effectiveOn: today } as typeof entries[number]['tariffs'][number] } : st; });
            guide = catalogueGuide(states, { ...viewer, approve: tr => decide.has(tr.itemId) ? true : viewer.approve(tr) }, moduleOpen);
          }
          else if (view === 'catalogue' && item) guide = itemGuide(stateOf(item, team?.openSlots), viewer, moduleOpen && !ticketingRefusal(settings && { ticketing: settings.ticketing }, item.kind), /data-form="submit"/.test(rendered.options.body));
          return page(guide ? guided(rendered, guide, await ticketPeople()) : rendered);
        }
        if (a === 'slots' && b && !c) {
          if (!slots || !registry) return notFound();
          const temple = await registry.settings(active.institution);
          const { slot, holds } = await slots.slotDetail(session, decodeURIComponent(b));
          const { item, slots: list, now, through } = await slots.slotsFor(session, slot.itemId);
          if (!t.groups.has('tariff')) return notFound();
          const writable = !ticketingRefusal(temple, slot.kind);
          const itemWritable = !ticketingRefusal(temple, item.kind);
          const canCreate = (active.permissions.includes('slot.configure') || active.permissions.includes('ticket.slot.configure')) && itemWritable;
          const viewer: CatalogueViewer = { role: active.role, eoFinal: active.eoFinal, propose: active.permissions.includes('tariff.propose'), approve: () => false, submit: false, manageDevices: active.permissions.includes('device.manage'), counters: await counterCount() };
          return page(guided(slotsDrawer(item, list, active.permissions, itemWritable, now, through), slotsGuide(item.name, list.length, canCreate, itemWritable, viewer), await ticketPeople()), slotDrawer(slot, holds, active.permissions, writable, now, through));
        }
        if (a === 'profile' && !b) {
          if (!registry || !t.visible.modules) return notFound();
          const found = await registry.temple(session, active.institution).catch(() => null);
          if (!found) return notFound();
          const { temple, changes } = found;
          const extras = await profileExtras({ registry, access, hospitality }, session, temple, changes, new URLSearchParams(req.url?.split('?')[1]), 'temple');
          return page(templeProfileDrawer({ temple, changes, mode: 'temple', canRequest: active.permissions.includes('registry.module.request'), canDecide: false, personId: (await access.activeActor(session)).personId, extras }), undefined, ['/staff/media-upload.js']);
        }
        if (a === 'settings' && !b) {
          if (!registry) return notFound();
          const { temple, changes } = await registry.temple(session, active.institution);
          if (!t.groups.has('tariff')) return notFound();
          const [people, staff] = await Promise.all([t.templeScope ? ticketingPeople(session, t.templeScope) : Promise.resolve({}), access.roleCounts(session).catch(() => null)]);
          const request = hospitality ? await hospitality.moduleCatalogue.latestRequest(active.institution, 'ticketing').catch(() => null) : null;
          const counters = deviceAdmin ? (await deviceAdmin.counts(active.institution).catch(() => null))?.counters ?? null : null;
          return page(templeSettingsDrawer(temple, changes, active.permissions, { people, staff, viewer: { role: active.role, eoFinal: active.eoFinal }, request, counters }));
        }
        if (a === 'counter' && b === 'work' && !c) {
          if (!holdsRole(active, 'cashier') || !caps.counter || !active.permissions.includes('ticket.issue') || !slots || !bookings) return notFound();
          const setup = !!readiness && !readiness.open;
          const load = !setup && !!active.station;
          const [board, paid, cash, day, contacts] = await Promise.all([
            load ? slots.counterBoard(session) : undefined,
            load ? bookings.recentPaid(session) : undefined,
            load ? bookings.counterCash(session) : undefined,
            load && hospitality && caps.tills ? quietly(() => hospitality.tills.day(session, {})) : undefined,
            access.reviewContacts(session,active.id,[
              // The E-ticket administrator first (MA-1); the older seats only where a temple still has them.
              {roles:['ticketing-administrator','ticketing-supervisor'], permissions:['staff.session.end']},
              {roles:['ticketing-administrator','ticketing-supervisor'], permissions:['device.manage']},
              {roles:['ticketing-administrator', active.eoFinal ? 'ticketing-supervisor' : 'executive-officer'],
                permissions:[active.eoFinal ? 'ticket.slot.configure' : 'slot.configure']},
              {roles:['ticketing-administrator','ticketing-supervisor','device-support'], permissions:['device.register']},
              ...(setup ? [{roles:['registry-approver'],permissions:['registry.approve']},
                {roles:['registry-operator'],permissions:['registry.propose']}] : []),
            ],t.templeScope),
          ]);
          const person = (i: number) => {
            const c = contacts[i].flatMap(g => g.contacts).find(p => !p.you);
            return c?.name || c?.login;
          };
          // Who adds days: the E-ticket administrator where the temple has one, else the older role.
          const schedulerIsAdmin = contacts[2][0].contacts.some(p => !p.you);
          const agents = board?.agentIds.length && printAgents ? await quietly(() => printAgents.status(active.institution)) : null;
          const paired = agents?.filter(a => board?.agentIds.includes(a.printerId));
          const printerState = !board?.agentIds.length ? undefined : !paired ? 'unknown' as const :
            paired.some(a => a.lastSeenAt && Date.parse(a.lastSeenAt) >= Date.now()-60000) ? 'online' as const :
            paired.length ? 'offline' as const : 'unpaired' as const;
          if ((await access.profile(session)).active?.id !== active.id) throw new AccessError(409,'assignment_changed');
          const main = cashierWork({ setupState:readiness?.state, support:person(3), approver:setup ? person(4) : undefined, operator:setup ? person(5) : undefined, temple:name, station:active.station, cashier:t.identity?.name,
            board:board && {...board,printerState,paid,needsPrintEnrollment:t.identity?.needsPrintEnrollment}, cash, day, setup, closing:query.get('close') === '1',
            supervisor:person(0), devices:person(1), scheduler:person(2), schedulerIsAdmin, eoFinal:active.eoFinal, refunds:!!t.visible.refunds, tills:!!caps.tills,
            sales: query.get('close') === '1' && hospitality ? await hospitality.tills.mySales(session).catch(() => null) : null });
          return html(res, templeShell(active,t.visible,name,current,'My work',main,{
            registryCode:t.registryCode, workScope:view.workScope, mainClass:'cashier-home',
          }));
        }
        if (a === 'counter' && b === 'tickets' && !c) {
          if (!caps.assignTickets || !deviceAdmin) return notFound();
          const overview = await deviceAdmin.overview(session);
          if (!overview.canManage) return notFound();
          const chosen = overview.counters.find(x => x.id === query.get('counter')) ?? (!query.get('counter') && overview.counters.length === 1 ? overview.counters[0] : undefined);
          const summary = chosen ? (chosen.offeringIds == null ? 'all current and future tickets' : !chosen.offeringIds.length ? 'sales paused' : chosen.offeringIds.length === 1 ? (overview.catalogue?.find(i => i.id === chosen.offeringIds![0])?.name ?? '1 ticket') : chosen.offeringIds.length + ' tickets selected') : null;
          return page(guided(ticketAssignments(overview,query.get('counter')), assignTicketsGuide(chosen ? chosen.name.replace(/^syn-counter-0*(\d+)$/i, 'Counter $1') : null, summary, overview.counters.length, overview.canRegister), await ticketPeople()));
        }
        if (a === 'counter' && !b) {
          if (!caps.counter) return notFound();
          const hold = query.get('hold');
          if (hold) { res.writeHead(302, { location: holdUrl(hold.trim()), 'cache-control': 'no-store' }); return res.end(); }
          // Cashiers (ticket.issue) get the counter board; other counter roles keep the hold lookup.
          if (slots && active.permissions.includes('ticket.issue')) {
            const board = { ...await slots.counterBoard(session), cashier: t.identity?.name, needsPrintEnrollment:t.identity?.needsPrintEnrollment,
              paid: bookings ? await bookings.recentPaid(session) : undefined };
            const cash = bookings ? await bookings.counterCash(session) : undefined;
            const sales = hospitality ? await hospitality.tills.mySales(session).catch(() => null) : null;
            return page(counterPage(name, board, true, caps.tills, contact, cash, !!bookings && !!printing, holdsRole(active, 'cashier'), sales));
          }
          return page(counterPanel(name,caps.assignTickets));
        }
        // Pre-GCP batch 6: devotee services pages (the services authorize and evidence each read).
        if (a === 'devotee' && !d) {
          if (!hospitality || !caps.devotee) return notFound();
          const panel = await devoteeTemplePage(hospitality, session, name, b, c, query);
          return panel ? page(panel, undefined, b === 'guest-documents' && !c ? ['/staff/receipt-image.js'] : undefined) : notFound();
        }
        // M04-02: counter cash tills of an IST day (JSON at /v1/ticketing/tills?day=).
        if (a === 'counter' && b === 'tills' && !c) {
          if (!hospitality || !caps.tills) return notFound();
          const view = await hospitality.tills.day(session, { day: query.get('day') });
          const pairs = view.canIssue && view.today === view.day ? await access.tillCashiers(session) : null;
          const station = active.permissions.includes('ticket.issue') ? active.station : undefined;
          const ownTill = station ? view.tills.find(x => x.cashier.personId === view.personId && x.counter === station && (x.open || x.status === 'closing' || x.status === 'float_disputed')) : undefined;
          const available = pairs?.filter(p => !view.tills.some(x => x.open && (x.counter === p.station || x.cashier.personId === p.person))) ?? [];
          const tillGuide = tillsGuide({ canIssue: view.canIssue, canDecide: view.canDecide, ownStatus: ownTill?.status, openCount: view.tills.filter(x => x.open).length,
            issueAvailable: view.day === view.today && available.length > 0, waitingReceive: view.tills.filter(x => x.canReceive).length, waitingReview: view.tills.filter(x => x.canReview).length }, station);
          const people = await ticketPeople();
          const personNames = Object.fromEntries(Object.values(people).flat().filter(p => p.personId).map(p => [p.personId!, p.name]));
          const counterNames = deviceAdmin && view.canIssue ? Object.fromEntries((await deviceAdmin.overview(session).catch(() => null))?.counters.map(c => [c.id, c.name]) ?? []) : {};
          return page(guided(tillsPage(name, view, station, contact, pairs, query.get('request'), { counters: counterNames, people: personNames }), active.eoFinal ? { ...tillGuide, who: tillGuide.who?.map(w => ({ ...w, roles: w.roles.map(r => r === 'finance-approver' ? 'executive-officer' : r) })) } : tillGuide, people));
        }
        // The UPI QR picture for an open counter order of this temple (served from MyPrayer: pages load images only from here).
        // The QR picture of a UPI collection taken by staff of this temple (any module's counter form).
        if (a === 'upi-collect' && b && c === 'qr' && !d && upiCollect) {
          const actor = await access.activeActor(session);
          const institution = actor.assignment?.institution;
          const image = institution ? await upiCollect.qrImage({ personId: actor.personId, institution }, decodeURIComponent(b)).catch(() => null) : null;
          if (!image) return notFound();
          res.writeHead(200, { 'content-type': image.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
          return res.end(image.body);
        }
        if (a === 'counter' && b === 'upi-qr' && c && !d) {
          const orderId = decodeURIComponent(c);
          if (!bookings || !upi?.enabled || !await bookings.holdForOrder(session, orderId)) return notFound();
          const image = await upi.qrImage(orderId);
          if (!image) return notFound();
          res.writeHead(200, { 'content-type': image.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" });
          return res.end(image.body);
        }
        if (a === 'counter' && b === 'holds' && c && !d) {
          if (!bookings) return notFound();
          const { hold, order, receipt, events, expired, cash } = await bookings.holdView(session, decodeURIComponent(c));
          if (!t.groups.has('ticket')) return notFound();
          const printed = receipt && printing ? await printing.receiptPrinting(session, receipt) : null;
          const support = printed?.can.print && !printed.printers.length ? await access.reviewContacts(session,active.id,[
            {roles:['ticketing-administrator','ticketing-supervisor','device-support'],permissions:['device.register']},
            {roles:['ticketing-administrator','ticketing-supervisor'],permissions:['device.manage']},
          ],t.templeScope) : [];
          const contacts = support.map(stage => stage[0].contacts.map(p=>[p.name,p.login].filter(Boolean).join(' · ')).join(', '));
          const refundInfo = order && refunds ? await refunds.forOrder(session, order) : null;
          const upiInfo = order?.tender === 'upi' && upi?.enabled ? { available: await upi.available(order.institution), link: await upi.link(order.id), simulator: upi.simulator } : null;
          return page(holdDrawer(hold, order, receipt, events, active.permissions, bookings.simulatorEnabled,
            receipt && printed ? printingSection(receipt, printed, 'print-' + printKey().replaceAll('-', '').slice(0, 24),active.station,contacts) : '',
            order && refundInfo ? refundSection(order, refundInfo.refunds, refundInfo.canRequest) : '', expired, caps.tills, contact, cash, upiInfo), undefined, ['/staff/step-up.js', '/staff/receipt-image.js']);
        }
        if (a === 'seva-list' && !b) {
          if (!bookings || !active.permissions.includes('sankalpa.read')) return notFound();
          const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), day = query.get('date') ?? '';
          const view = await bookings.sankalpaList(session, /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : today);
          return page(sevaListPanel(view, today));
        }
        if (a === 'reprints' && !b) {
          if (!printing || !t.groups.has('ticket')) return notFound();
          const rq = await printing.reprintQueue(session);
          return page(guided(reprintsDrawer(rq), queueGuide({ id: 'reprints', kicker: 'E-ticketing · Reprints', pending: rq.pending.length, canDecide: rq.pending.some(r => !r.waitingFor && r.requestedBy !== rq.personId) || !rq.pending.length,
            what: 'reprint request', whats: 'reprint requests', decider: active.eoFinal ? 'executive-officer' : 'ticketing-administrator', asker: ['cashier'], moreLabel: 'Recent decisions',
            note: active.eoFinal ? (holdsRole(active, 'executive-officer') ? 'Every reprint request comes to you: only the Executive Officer approves reprints.' : escalatedNote(rq.pending)) : undefined }), await ticketPeople()));
        }
        // E-ticket operations report (admission and footfall, days and places, counters and payment methods, gate exceptions, reprints): read-only.
        if (a === 'ticket-reports' && !b) {
          if (!hospitality || !slots || !admission || !printing || !t.groups.has('ticket')) return notFound();
          const istDayOf = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
          const realDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
          const today = istDayOf(new Date());
          const to = realDay(query.get('to')) ? query.get('to')! : today, from = realDay(query.get('from')) ? query.get('from')! : istDayOf(new Date(Date.parse(to + 'T00:00:00Z') - 6 * 86400e3));
          if (from > to || Date.parse(to) - Date.parse(from) > 92 * 86400e3) throw new AccessError(400, 'invalid_period');
          const [util, act, reps, tx] = await Promise.all([slots.utilisationReport(session, from, to), admission.activityReport(session, from, to), printing.reprintReport(session, from, to),
            hospitality.reports.transactions(session, { module: 'eticket', from, to })]);
          const ops = eticketOpsPage({ temple: tx.temple.name, from, to, util, scans: act.scans.map(x => ({ ...x, reason: x.reason })), exceptions: act.exceptions, reprints: reps, rows: tx.rows, truncated: tx.truncated });
          return page(panel({ id: 'page-title', title: ops.title, subtitle: ops.subtitle, close: '/temple', back: '/temple/reports', backLabel: 'Reports today', body: ops.body }));
        }
        // Donation and hundi reports (Red Team Phase 4, round 2): fourteen read-only reports, a period filter, CSV and an A4 print with the temple's logo, header, footer and page numbers.
        if (a === 'fund-reports' && !b && !c) {
          if (!hospitality || !funds || !caps.reports) return notFound();
          const kind = isFundReportKind(query.get('kind')) ? query.get('kind') as FundReportKind : 'daily';
          const istDayOf = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
          const realDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
          const today = istDayOf(new Date());
          const to = realDay(query.get('to')) ? query.get('to')! : today, from = realDay(query.get('from')) ? query.get('from')! : to.slice(0, 8) + '01';
          if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400e3) throw new AccessError(400, 'invalid_period');
          const { report, data, by } = await hospitality.reports.fundReport(session, kind, from, to);
          const qs = `kind=${kind}&from=${from}&to=${to}`;
          if (query.get('format') === 'csv') {
            res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="fund-${kind}-${from}-to-${to}.csv"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(fundReportCsv(report, data));
          }
          const cell = (v: string, num?: boolean) => `<td${num ? ' class="n"' : ''}>${escapeHtml(v)}</td>`;
          const table = report.rows.length ? `<div class="table-wrap"><table class="report-table" data-fund-report-table="${kind}"><thead><tr>${report.columns.map(c => `<th scope="col"${c.num ? ' class="n"' : ''}>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>` +
            report.rows.map((r, ri) => `<tr>${r.map((v, i) => i === 0 ? `<th scope="row">${report.links?.[ri] ? `<a href="${escapeHtml(report.links[ri]!)}" data-fund-report-open>${escapeHtml(v)}</a>` : escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr>`).join('') + '</tbody>' +
            (report.total ? `<tfoot><tr class="report-total">${report.total.map((v, i) => i === 0 ? `<th scope="row">${escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr></tfoot>` : '') + '</table></div>' : `<p class="muted" data-fund-report-empty>${escapeHtml(report.empty)}</p>`;
          const generated = new Date(data.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
          if (query.get('format') === 'print') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(report.title)} · ${escapeHtml(data.temple.name)}</title><link rel="stylesheet" href="/staff/report-print.css"></head><body data-report-print data-fund-report-print="${kind}">` +
              `<p class="bar"><button type="button" data-print>Print or save as PDF</button></p>` +
              `<header><img src="/temple/logo" alt="" width="56" height="56"><div><p class="kn">ಕರ್ನಾಟಕ ಸರ್ಕಾರ · ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><h1>${escapeHtml(report.title)}</h1><p>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</p><p>Period ${escapeHtml(from)} to ${escapeHtml(to)} · Prepared by ${escapeHtml(by)} · ${escapeHtml(generated)}</p><p class="muted">${escapeHtml(report.lead)}</p></div></header>` +
              table + `<p class="muted">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
              `<footer class="foot"><span>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</span><span>Synthetic demonstration data where marked</span></footer><script src="/staff/report-print.js"></script></body></html>`);
          }
          const tabs = fundReportKinds.map(k => `<a class="chip${k[0] === kind ? ' on' : ''}" href="/temple/fund-reports?kind=${k[0]}&from=${from}&to=${to}"${k[0] === kind ? ' aria-current="page"' : ''}>${escapeHtml(k[1])}</a>`).join(' ');
          const filter = `<form method="get" action="/temple/fund-reports" class="filters" data-fund-report-period><input type="hidden" name="kind" value="${kind}"><label>From <input type="date" name="from" value="${from}" required></label><label>To <input type="date" name="to" value="${to}" required></label><button class="btn" type="submit">Show</button></form>`;
          const body = `<div data-fund-reports data-fund-report="${kind}"><nav class="chips" aria-label="Donation and hundi reports">${tabs}</nav>${filter}<p class="pa-lead">${escapeHtml(report.lead)}</p>${table}<p class="note">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
            `<p class="report-downloads"><a class="btn" href="/temple/fund-reports?${qs}&format=print" data-fund-report-print-link>Print or save as PDF (A4)</a> <a class="btn btn-secondary" href="/temple/fund-reports?${qs}&format=csv" data-fund-report-csv>Download CSV (Excel)</a> <a class="btn btn-secondary" href="/temple/reports">Back to Reports</a></p></div>`;
          return page(panel({ id: 'page-title', title: 'Donation and hundi reports', subtitle: `${data.temple.name} · ${from} to ${to}`, close: '/temple', back: '/temple/reports', backLabel: 'Reports today', body }));
        }
        // Accommodation reports (Red Team Phase 5): fifteen read-only reports, a period filter, CSV and an A4 print with the temple's logo, header, footer and page numbers.
        if (a === 'stay-reports' && !b && !c) {
          if (!hospitality || !caps.reports) return notFound();
          const kind = isStayReportKind(query.get('kind')) ? query.get('kind') as StayReportKind : 'availability';
          const istDayOf = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
          const realDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
          const today = istDayOf(new Date());
          const to = realDay(query.get('to')) ? query.get('to')! : today, from = realDay(query.get('from')) ? query.get('from')! : to.slice(0, 8) + '01';
          if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400e3) throw new AccessError(400, 'invalid_period');
          const facilityParam = query.get('facility') && /^[0-9a-f-]{36}$/.test(query.get('facility')!) ? query.get('facility')! : undefined;
          const { report: english, data, by, facilities, facility } = await hospitality.reports.stayReport(session, kind, from, to, facilityParam);
          const kn = query.get('lang') === 'kn';
          const report = kn ? translateStayReport(english) : english;
          const qs = `kind=${kind}&from=${from}&to=${to}${facility ? '&facility=' + facility.id : ''}${kn ? '&lang=kn' : ''}`;
          if (query.get('format') === 'csv') {
            res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="stays-${kind}-${from}-to-${to}.csv"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(stayReportCsv(english, data));
          }
          const cell = (v: string, num?: boolean) => `<td${num ? ' class="n"' : ''}>${escapeHtml(v)}</td>`;
          const table = report.rows.length ? `<div class="table-wrap"><table class="report-table" data-stay-report-table="${kind}"><thead><tr>${report.columns.map(c => `<th scope="col"${c.num ? ' class="n"' : ''}>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>` +
            report.rows.map((r, ri) => `<tr>${r.map((v, i) => i === 0 ? `<th scope="row">${report.links?.[ri] ? `<a href="${escapeHtml(report.links[ri]!)}" data-stay-report-open>${escapeHtml(v)}</a>` : escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr>`).join('') + '</tbody>' +
            (report.total ? `<tfoot><tr class="report-total">${report.total.map((v, i) => i === 0 ? `<th scope="row">${escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr></tfoot>` : '') + '</table></div>' : `<p class="muted" data-stay-report-empty>${escapeHtml(report.empty)}</p>`;
          const generated = new Date(data.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
          if (query.get('format') === 'print') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(`<!doctype html><html lang="${kn ? 'kn' : 'en'}"><head><meta charset="utf-8"><title>${escapeHtml(report.title)} · ${escapeHtml(data.temple.name)}</title><link rel="stylesheet" href="/staff/report-print.css"></head><body data-report-print data-stay-report-print="${kind}">` +
              `<p class="bar"><button type="button" data-print>Print or save as PDF</button></p>` +
              `<header><img src="/temple/logo" alt="" width="56" height="56"><div><p class="kn">ಕರ್ನಾಟಕ ಸರ್ಕಾರ · ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><h1>${escapeHtml(report.title)}</h1><p>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</p><p>${facility ? escapeHtml(facility.name) + ' · ' : ''}Period ${escapeHtml(from)} to ${escapeHtml(to)} · Prepared by ${escapeHtml(by)} · ${escapeHtml(generated)}</p><p class="muted">${escapeHtml(report.lead)}</p></div></header>` +
              table + `<p class="muted">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
              `<footer class="foot"><span>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</span><span>Synthetic demonstration data where marked</span></footer><script src="/staff/report-print.js"></script></body></html>`);
          }
          const tabs = stayReportKinds.map(k => `<a class="chip${k[0] === kind ? ' on' : ''}" href="/temple/stay-reports?kind=${k[0]}&from=${from}&to=${to}${facility ? '&facility=' + facility.id : ''}${kn ? '&lang=kn' : ''}"${k[0] === kind ? ' aria-current="page"' : ''}>${escapeHtml(kn ? (stayReportKn[k[1]] ?? k[1]) : k[1])}</a>`).join(' ');
          const filter = `<form method="get" action="/temple/stay-reports" class="filters" data-stay-report-period><input type="hidden" name="kind" value="${kind}"><label>From <input type="date" name="from" value="${from}" required></label><label>To <input type="date" name="to" value="${to}" required></label>${facilities.length > 1 ? `<label>${kn ? 'ಅತಿಥಿ ಗೃಹ' : 'Guest house'} <select name="facility" data-stay-report-facility><option value="">${kn ? 'ಎಲ್ಲವೂ' : 'All guest houses'}</option>${facilities.map(f => `<option value="${escapeHtml(f.id)}"${facility?.id === f.id ? ' selected' : ''}>${escapeHtml(f.name)}</option>`).join('')}</select></label>` : ''}${kn ? '<input type="hidden" name="lang" value="kn">' : ''}<button class="btn" type="submit">Show</button></form>`;
          const body = `<div data-stay-reports data-stay-report="${kind}"><nav class="chips" aria-label="Accommodation reports">${tabs}</nav>${filter}<h2 data-stay-report-title>${escapeHtml(report.title)}</h2><p class="pa-lead">${escapeHtml(report.lead)}</p>${table}<p class="note">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
            `<p class="report-downloads"><a class="btn btn-secondary" href="/temple/stay-reports?kind=${kind}&from=${from}&to=${to}${facility ? '&facility=' + facility.id : ''}${kn ? '' : '&lang=kn'}" data-stay-report-lang>${kn ? 'English' : 'ಕನ್ನಡ'}</a> <a class="btn" href="/temple/stay-reports?${qs}&format=print" data-stay-report-print-link>Print or save as PDF (A4)</a> <a class="btn btn-secondary" href="/temple/stay-reports?${qs}&format=csv" data-stay-report-csv>Download CSV (Excel)</a> <a class="btn btn-secondary" href="/temple/reports">Back to Reports</a></p></div>`;
          return page(panel({ id: 'page-title', title: kn ? 'ವಸತಿ ವರದಿಗಳು' : 'Accommodation reports', subtitle: `${data.temple.name} · ${facility ? facility.name + ' · ' : ''}${from} to ${to}`, close: '/temple', back: '/temple/reports', backLabel: 'Reports today', body }));
        }
        // Food and prasada reports (Red Team Phase 6): nineteen read-only reports, a period filter, CSV and an A4 print with the temple's logo, header, footer and page numbers.
        if (a === 'food-reports' && !b && !c) {
          if (!hospitality || !caps.reports) return notFound();
          const kind = isFoodReportKind(query.get('kind')) ? query.get('kind') as FoodReportKind : 'meals';
          const istDayOf = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
          const realDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
          const today = istDayOf(new Date());
          const to = realDay(query.get('to')) ? query.get('to')! : today, from = realDay(query.get('from')) ? query.get('from')! : to.slice(0, 8) + '01';
          if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400e3) throw new AccessError(400, 'invalid_period');
          const { report: english, data, by } = await hospitality.reports.foodReport(session, kind, from, to);
          const kn = query.get('lang') === 'kn';
          const report = kn ? translateFoodReport(english) : english;
          const qs = `kind=${kind}&from=${from}&to=${to}${kn ? '&lang=kn' : ''}`;
          if (query.get('format') === 'csv') {
            res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="food-${kind}-${from}-to-${to}.csv"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(foodReportCsv(english, data));
          }
          const cell = (v: string, num?: boolean) => `<td${num ? ' class="n"' : ''}>${escapeHtml(v)}</td>`;
          const table = report.rows.length ? `<div class="table-wrap"><table class="report-table" data-food-report-table="${kind}"><thead><tr>${report.columns.map(c => `<th scope="col"${c.num ? ' class="n"' : ''}>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>` +
            report.rows.map((r, ri) => `<tr>${r.map((v, i) => i === 0 ? `<th scope="row">${report.links?.[ri] ? `<a href="${escapeHtml(report.links[ri]!)}" data-food-report-open>${escapeHtml(v)}</a>` : escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr>`).join('') + '</tbody>' +
            (report.total ? `<tfoot><tr class="report-total">${report.total.map((v, i) => i === 0 ? `<th scope="row">${escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr></tfoot>` : '') + '</table></div>' : `<p class="muted" data-food-report-empty>${escapeHtml(report.empty)}</p>`;
          const generated = new Date(data.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
          if (query.get('format') === 'print') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(`<!doctype html><html lang="${kn ? 'kn' : 'en'}"><head><meta charset="utf-8"><title>${escapeHtml(report.title)} · ${escapeHtml(data.temple.name)}</title><link rel="stylesheet" href="/staff/report-print.css"></head><body data-report-print data-food-report-print="${kind}">` +
              `<p class="bar"><button type="button" data-print>Print or save as PDF</button></p>` +
              `<header><img src="/temple/logo" alt="" width="56" height="56"><div><p class="kn">ಕರ್ನಾಟಕ ಸರ್ಕಾರ · ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><h1>${escapeHtml(report.title)}</h1><p>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</p><p>Period ${escapeHtml(from)} to ${escapeHtml(to)} · Prepared by ${escapeHtml(by)} · ${escapeHtml(generated)}</p><p class="muted">${escapeHtml(report.lead)}</p></div></header>` +
              table + `<p class="muted">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
              `<footer class="foot"><span>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</span><span>Synthetic demonstration data where marked</span></footer><script src="/staff/report-print.js"></script></body></html>`);
          }
          const tabs = foodReportKinds.map(k => `<a class="chip${k[0] === kind ? ' on' : ''}" href="/temple/food-reports?kind=${k[0]}&from=${from}&to=${to}${kn ? '&lang=kn' : ''}"${k[0] === kind ? ' aria-current="page"' : ''}>${escapeHtml(kn ? (stayReportKn[k[1]] ?? k[1]) : k[1])}</a>`).join(' ');
          const filter = `<form method="get" action="/temple/food-reports" class="filters" data-food-report-period><input type="hidden" name="kind" value="${kind}"><label>From <input type="date" name="from" value="${from}" required></label><label>To <input type="date" name="to" value="${to}" required></label>${kn ? '<input type="hidden" name="lang" value="kn">' : ''}<button class="btn" type="submit">Show</button></form>`;
          const body = `<div data-food-reports data-food-report="${kind}"><nav class="chips" aria-label="Food and prasada reports">${tabs}</nav>${filter}<h2 data-food-report-title>${escapeHtml(report.title)}</h2><p class="pa-lead">${escapeHtml(report.lead)}</p>${table}<p class="note">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
            `<p class="report-downloads"><a class="btn btn-secondary" href="/temple/food-reports?kind=${kind}&from=${from}&to=${to}${kn ? '' : '&lang=kn'}" data-food-report-lang>${kn ? 'English' : 'ಕನ್ನಡ'}</a> <a class="btn" href="/temple/food-reports?${qs}&format=print" data-food-report-print-link>Print or save as PDF (A4)</a> <a class="btn btn-secondary" href="/temple/food-reports?${qs}&format=csv" data-food-report-csv>Download CSV (Excel)</a> <a class="btn btn-secondary" href="/temple/reports">Back to Reports</a></p></div>`;
          return page(panel({ id: 'page-title', title: kn ? 'ಆಹಾರ ಮತ್ತು ಪ್ರಸಾದ ವರದಿಗಳು' : 'Food and prasada reports', subtitle: `${data.temple.name} · ${from} to ${to}`, close: '/temple', back: '/temple/reports', backLabel: 'Reports today', body }));
        }
        // Stores dashboard (Phase 7): what the Executive Officer looks at today, with who acts on each exception. The District Commissioner sees the same cards for every temple on the Ministry hospitality page.
        if (a === 'stores-dashboard' && !b && !c) {
          if (!hospitality || !caps.reports) return notFound();
          const dash = await hospitality.reports.storesDashboard(session);
          return page(panel({ id: 'page-title', title: 'Procurement and stores today', subtitle: dash.level === 'jurisdiction' ? 'Every temple in your district' : dash.temples[0]?.name ?? '', close: '/temple', back: '/temple/reports', backLabel: 'Reports today',
            body: `<div data-stores-dashboard>${storesDashHtml(dash.temples) || '<p class="muted">No temple here runs Procurement and stores yet.</p>'}<p><a class="btn" href="/temple/stores-reports">Procurement and stores reports</a></p></div>` }));
        }
        // Procurement and stores reports (Red Team Phase 7): twenty read-only reports, a period filter, CSV and an A4 print with the temple's logo, header, footer and page numbers.
        if (a === 'stores-reports' && !b && !c) {
          if (!hospitality || !caps.reports) return notFound();
          const kind = isStoresReportKind(query.get('kind')) ? query.get('kind') as StoresReportKind : 'requisitions';
          const istDayOf = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
          const realDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
          const today = istDayOf(new Date());
          const to = realDay(query.get('to')) ? query.get('to')! : today, from = realDay(query.get('from')) ? query.get('from')! : to.slice(0, 8) + '01';
          if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400e3) throw new AccessError(400, 'invalid_period');
          const { report: english, data, by } = await hospitality.reports.storesReport(session, kind, from, to);
          const kn = query.get('lang') === 'kn';
          const report = kn ? translateStoresReport(english) : english;
          const qs = `kind=${kind}&from=${from}&to=${to}${kn ? '&lang=kn' : ''}`;
          if (query.get('format') === 'csv') {
            res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="stores-${kind}-${from}-to-${to}.csv"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(storesReportCsv(english, data));
          }
          const cell = (v: string, num?: boolean) => `<td${num ? ' class="n"' : ''}>${escapeHtml(v)}</td>`;
          const table = report.rows.length ? `<div class="table-wrap"><table class="report-table" data-stores-report-table="${kind}"><thead><tr>${report.columns.map(c => `<th scope="col"${c.num ? ' class="n"' : ''}>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>` +
            report.rows.map((r, ri) => `<tr>${r.map((v, i) => i === 0 ? `<th scope="row">${report.links?.[ri] ? `<a href="${escapeHtml(report.links[ri]!)}" data-stores-report-open>${escapeHtml(v)}</a>` : escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr>`).join('') + '</tbody>' +
            (report.total ? `<tfoot><tr class="report-total">${report.total.map((v, i) => i === 0 ? `<th scope="row">${escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr></tfoot>` : '') + '</table></div>' : `<p class="muted" data-stores-report-empty>${escapeHtml(report.empty)}</p>`;
          const generated = new Date(data.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
          if (query.get('format') === 'print') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(`<!doctype html><html lang="${kn ? 'kn' : 'en'}"><head><meta charset="utf-8"><title>${escapeHtml(report.title)} · ${escapeHtml(data.temple.name)}</title><link rel="stylesheet" href="/staff/report-print.css"></head><body data-report-print data-stores-report-print="${kind}">` +
              `<p class="bar"><button type="button" data-print>Print or save as PDF</button></p>` +
              `<header><img src="/temple/logo" alt="" width="56" height="56"><div><p class="kn">ಕರ್ನಾಟಕ ಸರ್ಕಾರ · ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><h1>${escapeHtml(report.title)}</h1><p>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</p><p>Period ${escapeHtml(from)} to ${escapeHtml(to)} · Prepared by ${escapeHtml(by)} · ${escapeHtml(generated)}</p><p class="muted">${escapeHtml(report.lead)}</p></div></header>` +
              table + `<p class="muted">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
              `<footer class="foot"><span>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</span><span>Synthetic demonstration data where marked</span></footer><script src="/staff/report-print.js"></script></body></html>`);
          }
          const tabs = storesReportKinds.map(k => `<a class="chip${k[0] === kind ? ' on' : ''}" href="/temple/stores-reports?kind=${k[0]}&from=${from}&to=${to}${kn ? '&lang=kn' : ''}"${k[0] === kind ? ' aria-current="page"' : ''}>${escapeHtml(kn ? (storesReportKn[k[1]] ?? k[1]) : k[1])}</a>`).join(' ');
          const filter = `<form method="get" action="/temple/stores-reports" class="filters" data-stores-report-period><input type="hidden" name="kind" value="${kind}"><label>From <input type="date" name="from" value="${from}" required></label><label>To <input type="date" name="to" value="${to}" required></label>${kn ? '<input type="hidden" name="lang" value="kn">' : ''}<button class="btn" type="submit">Show</button></form>`;
          const body = `<div data-stores-reports data-stores-report="${kind}"><nav class="chips" aria-label="Procurement and stores reports">${tabs}</nav>${filter}<h2 data-stores-report-title>${escapeHtml(report.title)}</h2><p class="pa-lead">${escapeHtml(report.lead)}</p>${table}<p class="note">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
            `<p class="report-downloads"><a class="btn btn-secondary" href="/temple/stores-reports?kind=${kind}&from=${from}&to=${to}${kn ? '' : '&lang=kn'}" data-stores-report-lang>${kn ? 'English' : 'ಕನ್ನಡ'}</a> <a class="btn" href="/temple/stores-reports?${qs}&format=print" data-stores-report-print-link>Print or save as PDF (A4)</a> <a class="btn btn-secondary" href="/temple/stores-reports?${qs}&format=csv" data-stores-report-csv>Download CSV (Excel)</a> <a class="btn btn-secondary" href="/temple/reports">Back to Reports</a></p></div>`;
          return page(panel({ id: 'page-title', title: kn ? 'ಖರೀದಿ ಮತ್ತು ದಾಸ್ತಾನು ವರದಿಗಳು' : 'Procurement and stores reports', subtitle: `${data.temple.name} · ${from} to ${to}`, close: '/temple', back: '/temple/reports', backLabel: 'Reports today', body }));
        }
        // Stores dashboard (Phase 8): what the Executive Officer looks at today, with who acts on each exception. The District Commissioner sees the same cards for every temple on the Ministry hospitality page.
        if (a === 'ritual-dashboard' && !b && !c) {
          if (!hospitality || !caps.reports) return notFound();
          const dash = await hospitality.reports.ritualDashboard(session);
          return page(panel({ id: 'page-title', title: 'Calendar, rituals and seva today', subtitle: dash.level === 'jurisdiction' ? 'Every temple in your district' : dash.temples[0]?.name ?? '', close: '/temple', back: '/temple/reports', backLabel: 'Reports today',
            body: `<div data-ritual-dashboard>${ritualDashHtml(dash.temples) || '<p class="muted">No temple here runs Calendar and rituals yet.</p>'}<p><a class="btn" href="/temple/ritual-reports">Calendar, rituals and seva reports</a></p></div>` }));
        }
        // Calendar, rituals and seva reports (Red Team Phase 8): twenty-two read-only reports, a period filter, CSV and an A4 print with the temple's logo, header, footer and page numbers.
        if (a === 'ritual-reports' && !b && !c) {
          if (!hospitality || !caps.reports) return notFound();
          const kind = isRitualReportKind(query.get('kind')) ? query.get('kind') as RitualReportKind : 'calendar';
          const istDayOf = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
          const realDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
          const today = istDayOf(new Date());
          const to = realDay(query.get('to')) ? query.get('to')! : today, from = realDay(query.get('from')) ? query.get('from')! : to.slice(0, 8) + '01';
          if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400e3) throw new AccessError(400, 'invalid_period');
          const { report: english, data, by } = await hospitality.reports.ritualReport(session, kind, from, to);
          const kn = query.get('lang') === 'kn';
          const report = kn ? translateRitualReport(english) : english;
          const qs = `kind=${kind}&from=${from}&to=${to}${kn ? '&lang=kn' : ''}`;
          if (query.get('format') === 'csv') {
            res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="rituals-${kind}-${from}-to-${to}.csv"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(ritualReportCsv(english, data));
          }
          const cell = (v: string, num?: boolean) => `<td${num ? ' class="n"' : ''}>${escapeHtml(v)}</td>`;
          const table = report.rows.length ? `<div class="table-wrap"><table class="report-table" data-ritual-report-table="${kind}"><thead><tr>${report.columns.map(c => `<th scope="col"${c.num ? ' class="n"' : ''}>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>` +
            report.rows.map((r, ri) => `<tr>${r.map((v, i) => i === 0 ? `<th scope="row">${report.links?.[ri] ? `<a href="${escapeHtml(report.links[ri]!)}" data-ritual-report-open>${escapeHtml(v)}</a>` : escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr>`).join('') + '</tbody>' +
            (report.total ? `<tfoot><tr class="report-total">${report.total.map((v, i) => i === 0 ? `<th scope="row">${escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr></tfoot>` : '') + '</table></div>' : `<p class="muted" data-ritual-report-empty>${escapeHtml(report.empty)}</p>`;
          const generated = new Date(data.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
          if (query.get('format') === 'print') {
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(`<!doctype html><html lang="${kn ? 'kn' : 'en'}"><head><meta charset="utf-8"><title>${escapeHtml(report.title)} · ${escapeHtml(data.temple.name)}</title><link rel="stylesheet" href="/staff/report-print.css"></head><body data-report-print data-ritual-report-print="${kind}">` +
              `<p class="bar"><button type="button" data-print>Print or save as PDF</button></p>` +
              `<header><img src="/temple/logo" alt="" width="56" height="56"><div><p class="kn">ಕರ್ನಾಟಕ ಸರ್ಕಾರ · ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><h1>${escapeHtml(report.title)}</h1><p>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</p><p>Period ${escapeHtml(from)} to ${escapeHtml(to)} · Prepared by ${escapeHtml(by)} · ${escapeHtml(generated)}</p><p class="muted">${escapeHtml(report.lead)}</p></div></header>` +
              table + `<p class="muted">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
              `<footer class="foot"><span>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</span><span>Synthetic demonstration data where marked</span></footer><script src="/staff/report-print.js"></script></body></html>`);
          }
          const tabs = ritualReportKinds.map(k => `<a class="chip${k[0] === kind ? ' on' : ''}" href="/temple/ritual-reports?kind=${k[0]}&from=${from}&to=${to}${kn ? '&lang=kn' : ''}"${k[0] === kind ? ' aria-current="page"' : ''}>${escapeHtml(kn ? (ritualReportKn[k[1]] ?? k[1]) : k[1])}</a>`).join(' ');
          const filter = `<form method="get" action="/temple/ritual-reports" class="filters" data-ritual-report-period><input type="hidden" name="kind" value="${kind}"><label>From <input type="date" name="from" value="${from}" required></label><label>To <input type="date" name="to" value="${to}" required></label>${kn ? '<input type="hidden" name="lang" value="kn">' : ''}<button class="btn" type="submit">Show</button></form>`;
          const body = `<div data-ritual-reports data-ritual-report="${kind}"><nav class="chips" aria-label="Calendar, rituals and seva reports">${tabs}</nav>${filter}<h2 data-ritual-report-title>${escapeHtml(report.title)}</h2><p class="pa-lead">${escapeHtml(report.lead)}</p>${table}<p class="note">${escapeHtml(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
            `<p class="report-downloads"><a class="btn btn-secondary" href="/temple/ritual-reports?kind=${kind}&from=${from}&to=${to}${kn ? '' : '&lang=kn'}" data-ritual-report-lang>${kn ? 'English' : 'ಕನ್ನಡ'}</a> <a class="btn" href="/temple/ritual-reports?${qs}&format=print" data-ritual-report-print-link>Print or save as PDF (A4)</a> <a class="btn btn-secondary" href="/temple/ritual-reports?${qs}&format=csv" data-ritual-report-csv>Download CSV (Excel)</a> <a class="btn btn-secondary" href="/temple/reports">Back to Reports</a></p></div>`;
          return page(panel({ id: 'page-title', title: kn ? 'ಪೂಜೆ ಮತ್ತು ಸೇವಾ ವರದಿಗಳು' : 'Calendar, rituals and seva reports', subtitle: `${data.temple.name} · ${from} to ${to}`, close: '/temple', back: '/temple/reports', backLabel: 'Reports today', body }));
        }
        // Jewellery and heritage reports and dashboard (Red Team Phase 9): src/heritage-report-routes.ts.
        if ((a === 'heritage-reports' || a === 'heritage-dashboard') && !b && !c) {
          if (!hospitality || !caps.reports) return notFound();
          const r = await heritageReportRoute(a, hospitality, session, query, res, () => { throw new AccessError(400, 'invalid_period'); });
          if (!r) return notFound();
          if (r.kind === 'done') return;
          return page(panel({ id: 'page-title', title: r.title, subtitle: r.subtitle, close: '/temple', back: '/temple/reports', backLabel: 'Reports today', body: r.body }));
        }
        // Food dashboard (Phase 6): what the Executive Officer looks at today, with who acts on each exception. The District Commissioner sees the same cards for every temple on the Ministry hospitality page.
        if (a === 'food-dashboard' && !b && !c) {
          if (!hospitality || !caps.reports) return notFound();
          const dash = await hospitality.reports.foodDashboard(session);
          return page(panel({ id: 'page-title', title: 'Food and prasada today', subtitle: dash.level === 'jurisdiction' ? 'Every temple in your district' : dash.temples[0]?.name ?? '', close: '/temple', back: '/temple/reports', backLabel: 'Reports today',
            body: `<div data-food-dashboard>${foodDashHtml(dash.temples) || '<p class="muted">No temple here runs Food and prasada yet.</p>'}<p><a class="btn" href="/temple/food-reports">Food and prasada reports</a></p></div>` }));
        }
        if (a === 'gate' && !b) {
          if (!admission || !t.groups.has('admission')) return notFound();
          if (!caps.gate) {
            if (caps.exceptions) { res.writeHead(302, { location: exceptionsUrl, 'cache-control': 'no-store' }); return res.end(); }
            return notFound();
          }
          const gate = await admission.gateView(session);
          return page(guided(gateDrawer(gate.station, gate.scans, gate.institution), { ...gateGuide(gate.station.replace(/^syn-(?:gate|counter)-0*(\d+)$/i, '$1'), gate.scans.length), who: [{ heading: 'Who decides exceptions', roles: [active.eoFinal ? 'executive-officer' : 'ticketing-administrator'] }, { heading: 'Scanner or device problems', roles: ['ticketing-administrator'] }] }, await ticketPeople()), undefined, ['/staff/gate.js']);
        }
        if (a === 'gate' && b === 'exceptions' && !c) {
          if (!admission || !caps.exceptions) return notFound();
          const q = await admission.exceptionQueue(session);
          const pendingEx = q.exceptions.filter(x => x.status === 'pending');
          return page(guided(exceptionsDrawer(q, q.canApprove && gateDevices ? await gateDevices.quarantineQueue(session) : null),
            queueGuide({ id: 'exceptions', kicker: 'E-ticketing · Gate exceptions', pending: pendingEx.length, canDecide: q.canApprove && pendingEx.some(x => x.requestedBy !== q.personId && !x.waitingFor) || (q.canApprove && !pendingEx.length),
              what: 'gate exception', whats: 'gate exceptions', decider: 'ticketing-supervisor', asker: ['gate-verifier'], emptyAction: q.canRequest ? { href: '/temple/gate', label: 'Back to the gate' } : undefined,
              note: active.eoFinal ? (holdsRole(active, 'executive-officer') ? 'Every gate exception comes to you: only the Executive Officer approves them.' : escalatedNote(pendingEx)) : undefined }), await ticketPeople()), undefined, ['/staff/gate.js']);
        }
        if (a === 'refunds' && !b) {
          if (!refunds || !caps.refunds) return notFound();
          const queue = await refunds.queue(session);
          const sales = bookings && caps.counter && ['ticket.lookup','refund.request'].every(p => active.permissions.includes(p))
            ? active.permissions.includes('ticket.issue') ? await bookings.recentPaid(session) : [] : undefined;
          if (sales && (await access.profile(session)).active?.id !== active.id) throw new AccessError(409,'assignment_changed');
          const openRefunds = queue.refunds.filter(r => r.status === 'pending');
          return page(guided(refundsDrawer(queue, sales), queueGuide({ id: 'refunds', kicker: 'E-ticketing · Refunds', pending: openRefunds.length, canDecide: queue.canApprove && (openRefunds.some(r => r.requestedBy !== queue.personId && !r.waitingFor) || !openRefunds.length),
            // Two levels at every temple (roles cleanup, PR 77): the finance approver or appointed administrator checks, the Executive Officer approves.
            what: 'refund request', whats: 'refund requests', decider: 'executive-officer', asker: ['cashier', 'ticketing-administrator', 'ticketing-supervisor'], emptyAction: sales ? { href: '/temple/counter#find-sale', label: 'Find a sale to refund' } : undefined,
            checker: active.eoFinal ? ['workflow-verifier'] : ['finance-approver', 'appointed-administrator'],
            note: active.eoFinal ? 'Two steps: a Workflow Verifier checks it first, then the Executive Officer approves. A Workflow Verifier is a second person at the temple who looks at a request before the Executive Officer decides: they check that the sale is real, the amount is right and the reason makes sense. They cannot approve it themselves.' : 'Two steps: the finance approver or appointed administrator checks it first, then the Executive Officer approves. With nobody else to check, it goes straight to the Executive Officer.' }),
            // At an EO-final temple the E-ticket administrator is the one who checks first (the verification queue), so name that person.
            await ticketPeople().then(p => active.eoFinal && !p['workflow-verifier']?.length && p['ticketing-administrator']?.length ? { ...p, 'workflow-verifier': p['ticketing-administrator'] } : p)));
        }
        if (a === 'finance' && !b) {
          if (!refunds || !caps.finance) return notFound();
          const report = await refunds.reconcile(session, { from: query.get('from'), to: query.get('to') });
          return page(guided(settlementDrawer(report, active.permissions.includes('refund.request')),
            settlementGuide(report.checks.collectionsMatchPayments && report.checks.refundsMatchPayouts, report.from === report.to ? report.from : report.from + ' to ' + report.to, report.exceptions.refundsOpen.length, report.exceptions.unfulfilledNotRefunded.length), await ticketPeople()));
        }
        // ---- Fund collection pages (the services authorize; the caps only decide whether the page exists for this assignment). ----
        if (a === 'donations' && funds) {
          const f = funds.donations;
          setCounterNames(deviceAdmin && active.institution ? await deviceAdmin.counterNames(active.institution).catch(() => ({})) : {});
          const guidanceFor = (state: string, people?: People) => moduleGuidance(state, active.role, abilitiesFor(active.permissions), !!funds.demoSeedHint, people);
          const has = (...p: string[]) => p.some(x => active.permissions.includes(x));
          const links = `<nav aria-label="Donation tools" data-fund-links>${[caps.reconcile ? '<a href="/temple/donations/reconcile">Bank deposits</a>' : '', caps.corrections ? '<a href="/temple/donations/corrections">Corrections</a>' : '',
            caps.certificates ? '<a href="/temple/donations/certificates">Donor certificates</a>' : '', t.visible.ledger ? '<a href="/temple/donations/ledger">Journal</a>' : ''].filter(Boolean).join('')}</nav>`;
          // TF-1: the temple's own funds (src/fund-heads.ts): list, propose, change, stop; the EO approves.
          if (b === 'funds' && funds.heads && caps.fundHeads && (!d || ['rename', 'stop', 'restart'].includes(d)) && !e) {
            const v = await funds.heads.view(session);
            const people = await fundPeople(session, { id: v.temple.id, stateScope: '', jurisdiction: v.temple.jurisdiction ?? '' }, !!active.eoFinal);
            const online = funds.online && v.can.propose || funds.online && v.can.decide ? await funds.online.view(session).catch(() => null) : null;
            const main = fundsPage(v, name, people, online ? onlineSection(online, people) : '');
            if (!c) return page(main);
            if (c === 'new' && !d) return v.can.propose ? page(main, newFundDrawer(v, people)) : page(main);
            const fund = v.funds.find(x => x.id === decodeURIComponent(c));
            if (!fund || !d) return notFound();
            return v.can.propose && !fund.pending ? page(main, fundChangeDrawer(v, fund, d as 'rename' | 'stop' | 'restart', people)) : page(main);
          }
          if ((!b || b === 'new' || b === 'receipts') && caps.donations) {
            if (!b || (b === 'new' && !c)) {
              const view = await f.counterView(session, query.get('day'));
              const people = await fundPeople(session, view.temple, !!active.eoFinal);
              return page(donationsPage(view, name, guidanceFor(view.module.state, people) + links, people, has('audit.read')), b === 'new' ? newDonationDrawer(view) : undefined);
            }
            if (b === 'receipts' && c && !d) {
              const purpose = query.get('purpose');
              const detail = await f.receipt(session, decodeURIComponent(c));
              const donor = purpose ? await f.donorDetail(session, { receipt: detail.receipt.id, purpose }) : undefined;
              const r = detail.receipt, policy = f.core.policy(r.institution);
              const view = await f.counterView(session, r.businessDay);
              const people = await fundPeople(session, view.temple, !!active.eoFinal);
              const extra = policy ? { photo: imageSection({ kind: 'donation', people, id: r.id, number: r.number, image: r.image, canAttach: has('donation.receipt.issue'), canView: detail.canRevealDonor,
                  locked: r.status === 'voided' || r.remittanceId || r.certificateId ? 'locked' : null, enabled: policy.images.donation !== 'off' && !!funds.images?.enabled() }),
                corrections: (funds.corrections ? donationCorrectionSection(r, policy, await funds.corrections.forTarget(r.id), policy.corrections.requestPermissions.filter(x => x !== 'hundi.count.record').some(x => has(x)), (await access.activeActor(session)).personId, donor?.donor, people) : ''),
                certificate: (funds.certificates ? certificateSection(r, await funds.certificates.forReceipt(r.id), certificateBlocker(r, policy), has(policy.taxCertificate.requesterPermission)) : '') } : {};
              return page(donationsPage(view, name, guidanceFor(view.module.state, people) + links, people, has('audit.read')), receiptDrawer(detail, donor, extra, people), ['/staff/receipt-image.js']);
            }
            if (b === 'receipts' && c && d === 'print' && !e) {
              const { receipt, donor, copy } = await f.donorDetail(session, { receipt: decodeURIComponent(c), purpose: 'receipt_print' });
              const { active: who } = await access.profile(session);
              res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
                'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
              return res.end(receiptPrintPage(receipt, donor, who?.role ?? '', new Date().toISOString(), copy));
            }
          }
          if (b === 'certificates' && !c) {
            if (!caps.certificates || !funds.certificates) return notFound();
            return page(certificatesPage(await funds.certificates.list(session), name, await fundPeople(session, { id: active.institution, stateScope: '', jurisdiction: active.jurisdiction ?? '' }, !!active.eoFinal)));
          }
          if (b === 'ledger' && !c) {
            if (!caps.ledger || !funds.books) return notFound();
            return page(ledgerPage(await funds.books.ledger(session, { from: query.get('from'), to: query.get('to') }), name));
          }
          if (b === 'corrections' && !c) {
            if (!caps.corrections || !funds.corrections) return notFound();
            return page(correctionsPage(await funds.corrections.list(session), name, await fundPeople(session, { id: active.institution, stateScope: '', jurisdiction: active.jurisdiction ?? '' }, !!active.eoFinal)));
          }
          if ((b === 'reconcile' && !c) || (b === 'remittances' && c && !d)) {
            if (!caps.reconcile) return notFound();
            const report = await f.reconciliation(session, { from: query.get('from'), to: query.get('to') });
            const summary = await funds.hundi.summary(active.institution, report.from, report.to);
            const alerts = funds.alerts ? await funds.alerts.forTemple(session) : null;
            const extra = links + (alerts ? alertsSection(alerts.alerts, alerts.canAcknowledge) : '');
            const people = await fundPeople(session, report.temple, !!active.eoFinal);
            const viewer = { login: (await access.activeActor(session)).personId };
            if (b === 'reconcile') return page(reconcilePage(report, summary, name, extra, people, viewer));
            const r = await f.remittanceView(session, decodeURIComponent(c));
            return page(reconcilePage(report, summary, name, extra, people, viewer), remittanceDrawer(r.remittance, r.receipts, r.canReview, r.personId, people));
          }
          return notFound();
        }
        if (a === 'hundi' && funds) {
          if (b === 'valuables' && (!c || !d)) {
            if (!caps.valuables || !funds.valuables) return notFound();
            const people = await fundPeople(session, { id: active.institution, stateScope: '', jurisdiction: active.jurisdiction ?? '' }, !!active.eoFinal), may = (x: string) => active.permissions.includes(x);
            // `viewer` only orders this person's waiting work in the side panel; the services decide what each person may do.
            const register = valuablesPage(await funds.valuables.register(session), name, people, { login: (await access.activeActor(session)).personId, custody: may('asset.custody.record'), value: may('asset.valuation.record'), decide: may('adjustment.approve') });
            return c ? page(register, valuableDrawer(await funds.valuables.item(session, decodeURIComponent(c)), people)) : page(register);
          }
          if (!caps.hundi) return notFound();
          const h = funds.hundi;
          const view = await h.overview(session);
          const alerts = funds.alerts ? await funds.alerts.forTemple(session) : null;
          const people = await fundPeople(session, view.temple, !!active.eoFinal);
          // People who may open the hundi page without a schedule power (a custodian, for one) simply do not see the schedule section.
          const schedule = funds.schedule && caps.hundi ? await funds.schedule.view(session).then(v => scheduleSection(v, people), () => '') : '';
          const main = hundiPage(view, name, (alerts ? alertsSection(alerts.alerts, alerts.canAcknowledge) : ''), moduleGuidance(view.moduleState, active.role, abilitiesFor(active.permissions), !!funds.demoSeedHint, people), people,
            { witness: view.policy.hundi.witnessPermissions.some(x => active.permissions.includes(x)), review: active.permissions.includes('adjustment.approve'), bank: active.permissions.includes('finance.reconcile'), audit: active.permissions.includes('audit.read') }, schedule);
          if (!b) return page(main);
          if (b === 'boxes' && c === 'new' && !d) return view.canRecord ? page(main, newBoxDrawer(view.policy)) : page(main);
          if (b === 'boxes' && c && d === 'open' && !e) {
            const box = view.boxes.find(x => x.id === decodeURIComponent(c));
            if (!box) return notFound();
            const sch = funds.schedule ? await funds.schedule.statusOf(box as never, new Date()) : null;
            return view.canRecord ? page(main, openBoxDrawer(box, sch?.status.state === 'on_schedule' && sch.status.nextDue ? { dueOn: sch.status.nextDue } : undefined)) : page(main);
          }
          if (b === 'boxes' && c && d === 'edit' && !e) {
            const box = view.boxes.find(x => x.id === decodeURIComponent(c));
            return box && view.canRecord ? page(main, boxEditDrawer(box, view.policy, people)) : notFound();
          }
          if (b === 'openings' && c && !d) {
            const id = decodeURIComponent(c);
            const detail = await h.opening(session, id);
            const stepUp = await access.stepUpStatus(session, 'hundi-witness:' + id);
            const o = detail.opening, has = (...p: string[]) => p.some(x => active.permissions.includes(x));
            const photo = imageSection({ kind: 'hundi', people, id: o.id, number: o.number, image: o.image, canAttach: detail.can.count, canView: true,
                locked: ['finalized', 'remitted'].includes(o.status) ? 'locked' : null, enabled: detail.policy.images.hundi !== 'off' && !!funds.images?.enabled() });
            const extra = (funds.corrections ? adjustmentSection(o, await funds.corrections.forTarget(o.id), detail.policy.corrections.requestPermissions.filter(x => x !== 'donation.receipt.issue').some(x => has(x)), (await access.activeActor(session)).personId, people) : '');
            return page(main, openingDrawer(detail, stepUp, extra, people, photo), ['/staff/step-up.js', '/staff/receipt-image.js']);
          }
          return notFound();
        }
        // ---- Accommodation and prasada pages (the services authorize; the caps only decide whether the page exists for this assignment). ----
        if (hospitality && a === 'grievances' && caps.grievances && !d) {
          const routed = await grievanceTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query,
            institution => access.roleHolders(session, institution, grievanceRoles), { support: [grievancePolicy.permissions.route, grievancePolicy.permissions.decide, 'temple.operations.read'].some(p => active.permissions.includes(p)) });
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        // Refund approvers reach only the ritual notifications (refunds to review after a cancellation); staff-assignment proposers and approvers
        // reach the priest qualifications.
        if (hospitality && a === 'rituals' && (caps.rituals || (b === 'notifications' && !c && (active.permissions.includes(ritualsPolicy.permissions.refundApprove) || active.permissions.includes(ritualsPolicy.permissions.refundCheck)))
          || (b === 'qualifications' && !c && [ritualsPolicy.permissions.qualifyRecord, ritualsPolicy.permissions.qualifyVerify].some(p => active.permissions.includes(p)))) && !d) {
          // Names and work mobiles of the temple's ritual people (read-only roster lookup) so priests show as people, not logins.
          const ritualRoster = ritualPeople({ ...(t.templeScope ? await access.roleHolders(session, t.templeScope.stateScope, ritualMinistryRoles, t.templeScope.jurisdiction).catch(() => ({})) : {}),
            ...await access.roleHolders(session, active.institution, ritualRoles).catch(() => ({})) });
          const routed = await ritualsTemplePage(hospitality.rituals, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, ritualRoster);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'governance' && caps.governance && !d) {
          const routed = await governanceTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), orderContact, await governanceUi(session, active, t.templeScope));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'staffing' && caps.staffing && !d) {
          const routed = await staffingTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), await governanceUi(session, active, t.templeScope));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'institutions' && caps.institutions && !d) {
          const routed = await institutionalTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query,
            roles => access.roleHolders(session, active.institution, roles).catch(() => ({})));
          if (!routed) return notFound();
          // Pre-GCP batch 10: the media upload script on every institutions page (publication drawers also open client-side).
          return page(routed.main, routed.drawer, routed.scripts ?? ['/staff/media-upload.js']);
        }
        if (hospitality && a === 'oversight' && caps.oversight && !d) {
          // Names and work mobiles on the oversight path (src/oversight-path.ts): read-only roster lookups, as on the e-ticketing path.
          const stateScope = registry ? (await registry.temple(session, active.institution).catch(() => null))?.temple.stateScope : undefined;
          const routed = await oversightTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), oversightPeople(session, stateScope));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        // Pre-GCP batch 4: procurement board, tender market and e-procurement controls (src/procurement-pages.ts).
        if (hospitality && a === 'procurement' && (caps.stores || caps.tenders) && !d) {
          const people = t.templeScope ? await access.roleHolders(session, t.templeScope.id, procurementRoles).catch(() => ({})) : {};
          const routed = await procurementTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), people);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'tender-market' && caps.tenders && !d) {
          const dirNone = caps.tendersContractor ? await access.staffDirectory(session, active.institution, pathPermissions, { contractorsMayRead: true }).catch(() => noDirectory) : noDirectory;
          const routed = await tenderMarketTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)))
            .catch(e => { if (caps.tendersContractor && !b && (e as { status?: number }).status === 403) return { main: noContractPage(name, dirNone, active.workOrderId) } as never; throw e; });
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'tenders' && caps.tenders) {
          // Names and work mobiles of the temple's own staff for the guided tender and works screens (src/tender-path.ts); none for contract staff.
          const dir = await access.staffDirectory(session, active.institution, pathPermissions, { contractorsMayRead: true }).catch(() => noDirectory);
          // A contractor whose seat is linked to no tender contract gets a clear page, not a refusal.
          const routed = await tendersTemplePage(hospitality, session, name, [b, c, d].map(x => x === undefined ? x : decodeURIComponent(x)), dir)
            .catch(e => { if (caps.tendersContractor && !b && (e as { status?: number }).status === 403) return { main: noContractPage(name, dir, active.workOrderId) } as never; throw e; });
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'amenities' && caps.amenities && !d) {
          // The people the amenity screens name (supervisors, the officer, attendants and barbers), read-only from the roster.
          const amenityPeople = await access.roleHolders(session, active.institution, ['amenities-administrator', 'module-supervisor', 'executive-officer', 'appointed-administrator', 'cashier', 'ritual-worker', 'access-administrator']).catch(() => ({}));
          const routed = await amenityTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, amenityPeople);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'heritage' && caps.heritage && !d) {
          const routed = await heritageTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), (id, me) => heritagePeople(session, id, me));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'festivals' && caps.festivals && !d) {
          // Festival Control UX: the temple's people by name and work mobile for the role cards (read-only roster lookup; none on failure).
          const fRoles = { approve: templeRolesWith('policy.approve', active.eoFinal), control: templeRolesWith('module.tasks.assign', active.eoFinal), configure: templeRolesWith('slot.configure', active.eoFinal) };
          const fPeople = await access.roleHolders(session, active.institution, [...new Set(['executive-officer', 'module-supervisor', 'crowd-worker', 'volunteer', ...fRoles.approve, ...fRoles.control, ...fRoles.configure, 'festival-administrator'])]).catch(() => ({}));
          const routed = await festivalTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, directoryOf(fPeople, fRoles));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && a === 'sanitation' && caps.sanitation && !d) {
          // Finance and stores can perform specific work without access to the cleaning board.
          const sp = sanitationPolicy.permissions;
          const holds = (p: string) => active.permissions.includes(p);
          const destination = b || ([...sp.read, ...sp.assigned].some(holds) ? undefined :
            [sp.stockReceive, sp.stockIssue].some(holds) ? 'stock' : 'contracts');
          const people = await sanitationPeopleFor(session, active);
          const routed = await sanitationTemplePage(hospitality.sanitation, session, name, [destination, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, hospitality, people);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer, routed.scripts);
        }
        if (hospitality && a === 'estate' && caps.estate && !d) {
          const routed = await estateTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), await estatePeople(session, active.institution, active.eoFinal));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (upiSetup && a === 'upi-setup' && !b) return page((await upiSetupPage(upiSetup, session)).main);
        // Pre-GCP batch 7 temple pages (src/extra-http.ts).
        if (hospitality) {
          const file = await extraTempleFile(hospitality, session, path, query);
          if (file) { res.writeHead(200, { 'content-type': file.type, 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff', 'content-disposition': file.disposition ?? (file.filename ? `attachment; filename="${file.filename.replace(/[^A-Za-z0-9._-]/g, '-')}"` : 'inline'), 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': file.type.startsWith('text/html') ? "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; script-src 'self'; frame-ancestors 'none'" : "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }); return res.end(file.body); }
          // Module 8 lifecycle pages name people (src/assets-path.ts); same page and checks as through extraTemplePage, with the roster lookup.
          if (a === 'assets' && b === 'lifecycle' && !(c === 'tags' && d?.endsWith('.svg'))) {
            const people = await access.roleHolders(session, active.institution, assetRoles).catch(() => ({}));
            const billsHere = c === 'depreciation' && !d && caps.assetsBills && !caps.assetsRegister;
            const life = await assetLifecyclePage(hospitality.assetLifecycle, session, name, [c, d].map(x => x === undefined ? x : decodeURIComponent(x)), people, {
              register: !!caps.assetsRegister, home: caps.assets ? '/temple/assets' : null,
              bills: billsHere ? (await hospitality.maintenanceBills.view(session)).bills.map(b => ({ id: b.id, vendor: b.vendor, asset: b.assetNumber, order: b.workOrderNumber, payableMinor: b.payableMinor, status: b.status })) : undefined });
            if (!life) return notFound();
            return page(life.main, life.drawer);
          }
          // The Modules page names who acts next: each module's administrator, the EO and the District Commissioner.
          if (a === 'modules' && !b) {
            const scope = t.templeScope;
            const people = { ...await access.roleHolders(session, active.institution, ['executive-officer', ...Object.keys(moduleAdministrators)]).catch(() => ({})),
              ...(scope?.stateScope ? await access.roleHolders(session, scope.stateScope, ['deputy-commissioner'], scope.jurisdiction).catch(() => ({})) : {}) };
            { const m = await templeModulesPage(hospitality.moduleCatalogue, hospitality.templeIdentity, session, people, navReach()); return page(m.main, undefined, m.scripts); }
          }
          const extraPeople = a === 'ritual-operations' || a === 'ritual-day' || a === 'ritual-materials' ? ritualPeople(await access.roleHolders(session, active.institution, ritualRoles).catch(() => ({}))) : undefined;
          const routed = await extraTemplePage(hospitality, session, name, [a, b, c, d].map(x => x === undefined ? x : decodeURIComponent(x)), query, extraPeople,
            a === 'identity-lifecycle' && !b ? await staffPeople(session, active.institution) : undefined);
          if (routed !== undefined) { if (!routed) return notFound(); return page(routed.main, routed.drawer, routed.scripts); }
        }
        if (hospitality && a === 'assets' && caps.assetsReporter && (b === 'mine' ? !c : b === 'report' && !caps.assetsRegister) && !d) {
          const people = await access.roleHolders(session, active.institution, assetRoles).catch(() => ({}));
          const routed = await assetsReporterPage(hospitality.assets, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), people, new URLSearchParams(req.url?.split('?')[1]));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer, routed.scripts);
        }
        if (hospitality && a === 'assets' && (caps.assets || (b === 'bills' && caps.assetsBills)) && !d) {
          const people = await access.roleHolders(session, active.institution, assetRoles).catch(() => ({}));
          const query = new URLSearchParams(req.url?.split('?')[1]);
          // Contractor bills from Assets (same page, forms and checks as Procurement › Maintenance bills; forms refresh this page).
          if (b === 'bills' && !c) {
            if (!caps.assetsBills) return notFound();
            // Each bill's repair by asset name and sign-off day, and who checks bills by name (mockup W5); read-only lookups.
            const ov = caps.assets ? await hospitality.assets.overview(session).catch(() => null) : null;
            const orders = Object.fromEntries((ov?.workOrders ?? []).map(w => [w.number, { asset: w.assetName, signedOff: w.signOff ? new Date(w.signOff.at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : undefined }]));
            const checker = (people as Record<string, { name: string }[]>)['maintenance-administrator']?.[0]?.name.split(' ')[0];
            return page(maintenanceBillsPage(await hospitality.maintenanceBills.view(session), name, { ...(caps.assets ? { home: '/temple/assets', homeLabel: 'Assets today' } : { home: '/temple', homeLabel: 'Today' }), stay: true, orders, checker }));
          }
          const life = hospitality.assetLifecycle;
          const routed = await assetsTemplePage(hospitality.assets, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), people, query, {
            waiting: caps.assetsLifecycle ? async () => lifecycleWaiting(await life.overview(session), people) : undefined,
            mine: caps.assetsLifecycle ? async () => lifecycleMine(await life.overview(session), people) : undefined,
            assetLife: caps.assetsLifecycle ? async id => { const o = await life.overview(session); const x = o.assets.find(a => a.id === id); if (!x) return null;
              return { value: x.valuation ? '₹' + ((x.bookValueMinor ?? 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : null, tag: x.tag, planned: o.schedules.filter(sc => sc.assetNumber === x.number && sc.active).length }; } : undefined,
            scan: !!caps.assetsTags && !!caps.assetsLifecycle, eoSigns: !!active.eoFinal, decider: active.role === 'executive-officer',
            bills: caps.assetsBills ? async () => { const bl = (await hospitality.maintenanceBills.view(session)).bills.filter(x => x.status === 'verified' || x.status === 'approved');
              return { count: bl.length, amountMinor: bl.reduce((n, x) => n + x.payableMinor, 0) }; } : undefined });
          if (!routed) return notFound();
          return page(routed.main, routed.drawer, routed.scripts);
        }
        if (hospitality && a === 'stores' && caps.stores && !d) {
          // UX: the stores loop names the people who act next (read-only roster lookup, src/stores-path.ts).
          const people = t.templeScope ? await access.roleHolders(session, t.templeScope.id, storesRoles).catch(() => ({})) : {};
          const routed = await storesTemplePage(hospitality, session, name, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, people);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (hospitality && (a === 'kitchen' || a === 'hospitality-accounts' || (a === 'accommodation' && b === 'housekeeping'))) {
          const crew = await hospitalityCrew(session, active, a === 'hospitality-accounts');
          const routed = await hospitalityTemplePage(hospitality, session, caps, name, [a, b, c, d].map(x => x === undefined ? x : decodeURIComponent(x)), query, crew);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer, routed.scripts);
        }
        if (a === 'accommodation' && hospitality && caps.accommodation) {
          const acc = hospitality.accommodation;
          if (b === 'lookup' && !c) {
            const found = await acc.lookup(session, query.get('q') ?? '');
            return page(lookupPage(found.results, found.query, name));
          }
          // Classic accommodation (src/accommodation-pages.ts): front desk, Rooms and prices, Book a room, and one page per booking for the whole stay.
          const [view, crew] = await Promise.all([acc.overview(session, query.get('day')), hospitalityCrew(session, active)]);
          const hk = caps.housekeeping ? await hospitality.housekeeping.overview(session).catch(() => null) : null;
          const scripts = ['/staff/hospitality.js', '/staff/accommodation-kn.js'];
          if (!b) return page(frontDeskPage(view, hk, crew, name, { canSetup: view.can.configure || view.can.proposeRate || !!(await setupSeat()) }), undefined, scripts);
          if (b === 'setup' && !c) return page(roomsSetupPage(view, hk, crew, name, { switchTo: view.can.configure || view.can.proposeRate ? null : await setupSeat() }), undefined, scripts);
          if (b === 'governance' && !c) return page(governancePage(await hospitality.stayGovernance.view(session), crew, name), undefined, scripts);
          if (b === 'dashboard' && !c) return page(dashboardPage(await hospitality.reports.stayDashboard(session), name), undefined, scripts);
          if (b === 'closures' && !c) {
            const gv = await hospitality.stayGovernance.view(session);
            const list = gv.changes.filter(x => x.kind === 'closure' && ['proposed', 'eo_approved', 'approved'].includes(x.status));
            const views = await Promise.all(list.map(x => hospitality.accommodation.closureView(session, x.id)));
            return page(closuresPage(gv, views, crew, name), undefined, scripts);
          }
          if (b === 'bookings' && c === 'new' && !d) return page(bookRoomPage(view, crew, name, query.get('roomType'), [...hospitalityPolicy.accommodation.paymentModes, ...(hospitality.online ? ['online'] : [])]), undefined, scripts);
          if (b === 'bookings' && c && d === 'receipt' && path.split('/')[6]) {
            const detail = await acc.booking(session, decodeURIComponent(c));
            const number = decodeURIComponent(path.split('/')[6]);
            const r = detail.booking.receipts?.find(x => x.number === number);
            if (!r) return notFound();
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(receiptPage(detail.booking, r));
          }
          if (b === 'bookings' && c && !d) {
            const detail = await acc.booking(session, decodeURIComponent(c));
            const [work, gid, extras] = await Promise.all([hospitality.housekeeping.forBooking(session, detail.booking).catch(() => null),
              hospitality.guestIds.status(session, detail.booking.id).catch(() => null), bookingExtras(hospitality, session, detail.booking, { revealOnly: true })]);
            return page(stayPage(detail, work, gid, extras, crew, name), undefined, scripts);
          }
          return notFound();
          // The viewer's other seat at this temple that sets up rooms (module supervisor), offered as a one-click switch on Rooms and prices.
          async function setupSeat() {
            const { assignments } = await access.profile(session).catch(() => ({ assignments: [] as { id: string; role: string; institution: string }[] }));
            const seat = assignments.find(x => x.institution === active.institution && x.role === 'module-supervisor' && x.id !== active.id);
            return seat ? { id: seat.id, role: seat.role } : null;
          }
        }
        // Deity Home Booking (Calendar & Rituals; src/deity-visits-pages.ts): the desk, Book a deity visit, one page per visit, Deities and day rates.
        if (a === 'deity-visits' && hospitality && caps.rituals) {
          const people = await access.roleHolders(session, active.institution, deityRoles).catch(() => ({}));
          // The receipt opens on its own page, like a printed e-ticket; an unpaid visit has none, so it goes back to the visit.
          if (b === 'visits' && c && d === 'receipt' && !e) {
            const visit = await hospitality.deityVisits.visit(session, decodeURIComponent(c));
            const document = deityReceiptPage(visit, people, new Date().toISOString());
            if (!document) { res.writeHead(302, { location: deityVisitUrl(visit.visit.id), 'cache-control': 'no-store' }); return res.end(); }
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff',
              'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
            return res.end(document);
          }
          if (b === 'visits' && c && !d) return page(visitPage(await hospitality.deityVisits.visit(session, decodeURIComponent(c)), people), undefined, ['/staff/deity-visits.js']);
          const view = await hospitality.deityVisits.overview(session);
          if (!b) return page(deskPage(view, people));
          if (b === 'book' && !c) return page(bookPage(view, people, { deity: query.get('deity'), from: query.get('from') }), undefined, ['/staff/deity-visits.js']);
          if (b === 'deities' && !c) return page(deitiesPage(view, people, await hospitality.stayGovernance.view(session).then(g => ({ changes: g.changes.map(x => ({ id: x.id, kind: x.kind, subject: x.subject, status: x.status, proposedBy: x.proposedBy, reason: x.reason })), can: { eo: g.can.eo } })).catch(() => null)));
          return notFound();
        }
        if (a === 'prasada' && hospitality && caps.prasada) {
          const pr = hospitality.prasada;
          const [view, crew] = await Promise.all([pr.overview(session, query.get('day')), hospitalityCrew(session, active)]);
          const main = prasadaPage(view, name, crew);
          // Counter screens (mockup approved 2026-12-19): Serve, Give coupons and the Coupons list.
          const canServe = active.permissions.includes('meal.fulfil'), canGive = active.permissions.some(p => p === 'meal.fulfil' || p === 'ticket.issue');
          const pcScripts = ['/staff/prasada-counter.js'];
          if (b === 'serve' && !c) {
            if (!canServe) return notFound();
            const number = (query.get('coupon') ?? '').trim();
            let found = null; if (number) { try { found = await pr.coupon(session, number); } catch { found = null; } }
            return page(servePage(view, name, { number, found, canGive, done: query.get('done') ?? '' }), undefined, pcScripts);
          }
          if (b === 'give' && !c) {
            if (!canGive) return notFound();
            return page(givePage(view, name, { done: query.get('done') ?? '', slot: query.get('slot') ?? '', qty: Number(query.get('qty') ?? 1) || 1, modes: [...hospitalityPolicy.prasada.paymentModes, ...(hospitality.online ? ['online'] : [])], canServe }), undefined, pcScripts);
          }
          if (b === 'order' && !c) { const officer = !canGive && active.permissions.includes('tariff.approve'); if (!canGive && !officer) return notFound(); return page(orderPage(view, name, { officerOnly: officer, done: query.get('done') ?? '', q: query.get('q') ?? '', page: Number(query.get('page') ?? 1), modes: [...hospitalityPolicy.prasada.paymentModes], canServe }), undefined, pcScripts); }
          if (b === 'count' && !c) { if (!canServe) return notFound(); return page(countPage(view, name, { done: query.get('done') ?? '', canGive }), undefined, pcScripts); }
          if (b === 'coupons' && !c) return page(couponsPage(view, name, { canServe, canGive }), undefined, pcScripts);
          // Counter-only staff land on their counter screen; the Today board is for the people who set up, decide or oversee.
          if (!b && (canServe || canGive) && !caps.prasadaSetup && !active.permissions.includes('temple.operations.read') && !query.get('day')) { res.writeHead(302, { location: canServe ? '/temple/prasada/serve' : '/temple/prasada/give', 'cache-control': 'no-store' }); return res.end(); }
          if (!b) return page(main);
          if (b === 'setup' && !c) return page(view.can.configure || view.can.stock || view.can.proposeRate || view.can.decideRate ? itemsPage(view, crew, name, query.get('item') ?? '', await hospitality.stayGovernance.view(session).catch(() => null)) : prasadaSetupDrawer(view, crew));
          if (b === 'times' && !c) {
            if (!view.can.configure && !view.can.stock && !view.can.decideRate) return notFound();
            const shift = (n: number) => new Date(Date.parse(view.date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
            return page(timesPage(view, crew, { slot: query.get('slot') ?? '', prev: shift(-1), next: shift(1) }, await hospitality.foodSponsorship.overview(session).catch(() => null)));
          }
          if (b === 'issue' && !c) {
            const slot = query.get('slot') ?? '';
            if (!view.slots.some(s => s.id === slot)) return notFound();
            return page(main, issueCouponDrawer(view, slot, [...hospitalityPolicy.prasada.paymentModes, ...(hospitality.online ? ['online'] : [])]));
          }
          if (b === 'coupons' && c && !d) {
            const detail = await pr.coupon(session, decodeURIComponent(c));
            return page(detail.coupon.date === view.date ? main : prasadaPage(await pr.overview(session, detail.coupon.date), name, crew), couponDrawer(detail, await couponExtras(hospitality, session, detail.coupon), crew));
          }
          return notFound();
        }
        // MA-1: the e-ticket administrator's Counters page (src/counters-page.ts): create a counter, put a worker on it, count the cash handed over.
        if (a === 'counters' && !b) {
          if (!deviceAdmin || !caps.devices) return notFound();
          const ov = await deviceAdmin.overview(session);
          const workers = active.permissions.includes('counter.manage') ? await access.counterWorkers(session).catch(() => []) : [];
          const day = hospitality && caps.tills ? await hospitality.tills.day(session, {}).catch(() => null) : null;
          const names = new Map(workers.map(w => [w.personId, w.name]));
          const gate = gateDevices ? await gateDevices.overview(session).catch(() => null) : null;
          const staffNames = await access.counterWorkers(session).catch(() => []);
          for (const s of staffNames) if (!names.has(s.personId)) names.set(s.personId, s.name);
          const tab = query.get('tab') === 'printers' ? 'printers' : query.get('tab') === 'gates' ? 'gates' : 'counters';
          return page(countersPage({ temple: name, overview: ov, workers, handovers: day?.tills ?? [], canCreate: ov.canRegister,
            canAssign: active.permissions.includes('counter.manage'), nameOf: id => names.get(id) ?? id, selected: query.get('counter'), gatePhones: gate ? gate.devices.filter(d => d.status === 'active').length : null,
            tab, gates: gate, printer: query.get('printer'), phone: query.get('phone'), addPhone: query.get('add') === '1',
            agents: tab === 'printers' && printAgents ? await printAgents.status(active.institution) : null }), undefined, tab === 'counters' ? undefined : ['/staff/gate.js']);
        }
        if (a === 'devices' && !b) {
          if (!deviceAdmin || !caps.devices) return notFound();
          // PR-1 (Shashi 2026-12-19): the Devices page is replaced by the Printers and Gate phones tabs of Counters. ?classic=1 keeps the old
          // list for anyone who needs it while the new tabs settle (same forms, same endpoints).
          if (query.get('classic') !== '1') { res.writeHead(302, { location: query.get('tab') === 'gates' ? '/temple/counters?tab=gates' : '/temple/counters?tab=printers' }); return res.end(); }
          const support = await access.reviewContacts(session,active.id,[
            {roles:['ticketing-administrator','ticketing-supervisor','device-support'],permissions:['device.register']},
            {roles:['ticketing-administrator','ticketing-supervisor'],permissions:['device.manage']},
          ],t.templeScope);
          const ov = await deviceAdmin.overview(session);
          const counterLabel = (x: string) => x.replace(/^syn-counter-0*(\d+)$/i, 'Counter $1');
          const dg = devicesGuide({ counters: ov.counters.length, activePrinters: ov.counters.flatMap(c => c.printers).filter(p => p.status === 'active').length,
            unassignedActive: ov.unassigned.filter(p => p.status === 'active').length, countersWithoutPrinter: ov.counters.filter(c => c.status === 'active' && !c.printers.some(p => p.status === 'active')).map(c => counterLabel(c.name)),
            canRegister: ov.canRegister, canManage: ov.canManage, role: active.role,
            registrars: (['ticketing-supervisor', 'device-support'] as const).flatMap((role, i) => (support[0][i]?.contacts ?? []).map(p => ({ ...p, name: p.name || p.login || 'Staff member', role }))) });
          return page(guided(devicesDrawer(ov, gateDevices ? await gateDevices.overview(session) : null,
            printAgents ? await printAgents.status(active.institution) : null,
            support.map(stage=>stage[0].contacts.map(p=>[p.name,p.login].filter(Boolean).join(' · ')).join(', '))), dg, await ticketPeople()), undefined, ['/staff/gate.js', '/staff/devices.js']);
        }
        if (a === 'policies' && !b) {
          if (!policies || !caps.policies) return notFound();
          const pv = await policies.view(session);
          return page(guided(policiesPage(name, pv), policiesGuide({ canPropose: pv.canPropose, canApprove: pv.canApprove, proposed: pv.versions.filter(x => x.status === 'proposed' && x.proposedBy !== pv.personId).length,
            eoFinal: active.eoFinal, missing: (['refund', 'gate_exception', 'counter_till'] as const).filter(k => !pv.current[k] || pv.current[k]!.applied.source === 'pilot_default').map(k => ({ refund: 'refunds', gate_exception: 'gate exceptions', counter_till: 'cash tills' })[k]) }), await ticketPeople()));
        }
        if (a === 'transfers' && !b && !c) {
          if (!caps.users) return notFound();
          const roster = await access.rosterView(session);
          const isEo = !!roster.caps.approve;
          const [data, users] = isEo ? await Promise.all([access.transfersHere(session), access.usersAndRoles(session)]) : [{ institution: active.institution, items: [] as Transfer[] }, [] as Awaited<ReturnType<typeof access.usersAndRoles>>];
          return page(transfersPage({ temple: name, institution: data.institution, items: data.items, people: users.filter(u => u.roles.some(r => r.status === 'Active' && !r.delegatedBy) && u.accountId !== active.id).map(u => ({ id: u.accountId, name: u.name })),
            isEo, today: new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10) }));
        }
        if (a === 'people-reports' && !c && !b) {
          if (!caps.users) return notFound();
          const data = await access.peopleData(session);
          const kind = (reportKinds.find(k => k[0] === query.get('kind'))?.[0] ?? 'staff-register') as ReportKind;
          const rep = buildReport(kind, { institution: data.institution, templeName: name, now: data.now, accounts: data.accounts, requests: data.requests, events: data.events });
          if (query.get('format') === 'csv') {
            res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${kind}-${data.now.toISOString().slice(0, 10)}.csv"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(reportCsv(rep));
          }
          const cell = (v: string) => `<td>${escapeHtml(v)}</td>`;
          const todayLong = data.now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long' });
          if (query.get('format') === 'print') {
            // A clean A4 page for printing or saving as PDF: the report only (logo, title, temple, date, table, note, footer), no menus.
            const rows = rep.rows.map(r => `<tr>${r.map(cell).join('')}</tr>`).join('');
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
            return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(rep.title)} · ${escapeHtml(name)}</title><link rel="stylesheet" href="/staff/report-print.css"></head><body data-report-print>` +
              `<p class="bar"><button type="button" data-print>Print or save as PDF</button></p>` +
              `<header><img src="/staff/art/mytemple-logo" alt="" width="44" height="44"><div><h1>${escapeHtml(rep.title)}</h1><p>${escapeHtml(name)} · ${escapeHtml(todayLong)}</p><p class="muted">${escapeHtml(rep.about)}</p></div></header>` +
              (rep.rows.length ? `<table><thead><tr>${rep.columns.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table><p class="muted">${rep.rows.length} ${rep.rows.length === 1 ? 'line' : 'lines'}</p>` : `<p class="muted">${kind === 'unassigned' ? 'Every module administrator role is held by someone here.' : 'Nothing to show yet.'}</p>`) +
              (rep.note ? `<p class="muted">${escapeHtml(rep.note)}</p>` : '') + `<script src="/staff/report-print.js"></script></body></html>`);
          }
          const tabs = reportKinds.map(k => `<a class="chip${k[0] === kind ? ' on' : ''}" href="/temple/people-reports?kind=${k[0]}"${k[0] === kind ? ' aria-current="page"' : ''}>${escapeHtml(k[1])}</a>`).join(' ');
          const today = data.now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long' });
          return page(buildPanel({ id: 'page-title', title: 'People reports', subtitle: name, close: '/temple/users', back: '/temple/users', backLabel: 'Users & Roles',
            body: `<p class="ur-sub-head">${tabs}</p><section data-people-report="${kind}"><header class="report-head"><img src="/staff/art/mytemple-logo" alt="" width="40" height="40"><div><h2>${escapeHtml(rep.title)}</h2><p>${escapeHtml(name)} · ${escapeHtml(today)}</p><p class="muted">${escapeHtml(rep.about)}</p></div></header>` +
              `<p><a class="button" href="/temple/people-reports?kind=${kind}&format=csv">Download CSV</a> <a class="button" data-print-report href="/temple/people-reports?kind=${kind}&format=print" target="_blank" rel="noopener">Print or save as PDF</a> <span class="muted">${rep.rows.length} ${rep.rows.length === 1 ? 'line' : 'lines'}</span></p>` +
              (rep.rows.length ? `<div class="table-wrap"><table class="data"><thead><tr>${rep.columns.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${rep.rows.map(r => `<tr>${r.map((v, i) => kind === 'unassigned' && i === r.length - 1 ? `<td><a href="/temple/users">${escapeHtml(v)}</a> · <a href="/temple/users/new">add a new person</a></td>` : cell(v)).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="muted">${kind === 'unassigned' ? 'Every module administrator role is held by someone here.' : 'Nothing to show yet.'}</p>`) +
              (rep.note ? `<p class="muted">${escapeHtml(rep.note)}</p>` : '') + `<footer class="report-foot muted">mytemple · Karnataka HRI&amp;CE · ${escapeHtml(name)} · printed ${escapeHtml(today)} · page numbers are added by the printer</footer></section>` }));
        }
        if (a === 'users' && !c) {
          if (!caps.users) return notFound();
          const ctx = await usersContext(session, name, active.institution, active.id);
          if (!b) return page(usersPage(ctx, query.get('show') ?? 'all', query.get('q') ?? ''));
          if (b === 'new') return ctx.roster?.caps.add ? page(addPersonPage(ctx), undefined, ['/staff/staff-photo.js']) : notFound();
          const person = personPage(ctx, decodeURIComponent(b));
          return person ? page(person, undefined, ['/staff/staff-photo.js']) : notFound();
        }
        if (a === 'staff' && !b) {
          if (!caps.staff) return notFound();
          if (active.permissions.includes('photo.enroll')) return page(enrollmentPage(name));
          const view = await access.rosterView(session).catch(error => {
            if (error instanceof AccessError && error.status === 503) return { unavailable: true as const };
            throw error;
          });
          return page(staffPage(name, active.institution, view, deviceAdmin && 'caps' in view && view.caps.propose && !view.caps.vendor ? await deviceAdmin.staffCounters(session) : [],
            'caps' in view ? await staffPeople(session, active.institution, t.templeScope ?? undefined) : {}));
        }
        if (a === 'access' && !c) {
          if (!b) return page(accessPanel(active, name, 'temple', (await access.roleHolders(session, active.institution, ['access-administrator']).catch(() => ({} as People)))['access-administrator'] ?? []));
          const area = decodeURIComponent(b);
          const areaPage = areaPanel(active, area, name);
          if (!areaPage) return notFound();
          const permission = query.get('permission');
          if (!permission) return page(areaPage);
          const detail = permissionPanel(active, area, permission);
          return detail ? page(areaPage, detail) : notFound();
        }
        return notFound();
      }
      if (req.method === 'GET' && path?.startsWith('/ministry/art/')) {
        const { active } = await access.profile(session);
        if (active?.workspace !== 'ministry') throw new AccessError(403, 'ministry_assignment_required');
        const image = await ministryImage(path.slice('/ministry/art/'.length));
        if (image === null) return respond(res, 404, { error: 'not_found' });
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        return res.end(image);
      }
      if (req.method === 'GET' && (path === '/ministry' || path?.startsWith('/ministry/'))) {
        const m = await ministryFor(session);
        const { active, nav, caps } = m;
        const query = new URLSearchParams(req.url?.split('?')[1]);
        const current = req.url ?? path;
        const [, , a, b, c, d] = path.split('/');
        const notFound = () => respond(res, 404, { error: 'not_found' });
        const view = { workScope: workScope(session, active.id) };
        // Statewide readers must choose a real district before opening a district rule book.
        if (b === 'rules' && !c && !active.jurisdiction && !query.get('jurisdiction') && registry &&
            nav.some(g => g.links?.some(l => l.href === path))) {
          const districts = (await registry.overview(session)).jurisdictions;
          const links = districts.map(key => '<a href="' + escapeHtml(path + '?jurisdiction=' + encodeURIComponent(key)) + '">' + escapeHtml(key) + '</a>').join('');
          return html(res, ministryShell(active, nav, current, 'Choose a district',
            '<section class="ministry-scope"><h1>Choose a district</h1><p>Rules apply to one district. Choose the district whose rules you want to review.</p>' +
            (links ? '<nav class="ministry-directory">' + links + '</nav>' : '<p>No districts are available. Ask the Ministry registry team to check district setup.</p>') + '</section>', view));
        }
        const ministryBoard = (groups: typeof nav) => {
          const board = workload(groups, new Map(), active.role, query.has('approvals'));
          const { read } = board;
          if (hospitality) ministryWork(read, hospitality, session, active, registry ? async () => new Map((await registry.overview(session)).temples.map(t => [t.id, t.name])) : undefined);
          if (oversight) read('/ministry/districts', async add => {
            const places = await oversight.list(active);
            add(places.filter(t => t.exceptions > 0).length, 'Temples with exceptions', 'urgent', 'Review exceptions', '/ministry/districts?status=exceptions');
            add(places.filter(t => t.inspection === 'Due').length, 'Temples due for inspection', 'due', 'Find temples', '/ministry/districts?status=due');
          });
          if (registry) read('/ministry/registry', async (add, notify) => {
            const { temples, pending } = await registry.overview(session);
            const nameOf = (id: string) => temples.find(t => t.id === id)?.name ?? id;
            add(pending.length, 'Pending registry changes');
            // Temples that asked to open e-ticketing wait for a registry operator to forward the request (src/eticket-path.ts).
            if (active.permissions.includes('registry.propose')) {
              const asking = temples.filter(t => t.ticketing.state === 'requested' && !pending.some(c => c.templeId === t.id && c.kind !== 'onboard'));
              add(asking.length, 'Temples asking to open e-ticketing', 'due', 'Forward requests');
              for (const t of asking) notify(t.name + ' asks to open e-ticketing', entryUrl(t.id), 1,
                { status: 'Needs you to forward', action: 'Forward for approval', detail: 'Check the temple and forward its request. A different registry approver opens setup.' });
            }
            if (active.permissions.includes('registry.approve')) {
              const {personId} = await access.activeActor(session);
              for (const c of pending) if (c.proposedBy !== personId && c.proposed.nominee !== personId) {
                const ticket = c.kind === 'ticketing' || c.kind === 'activation';
                const toActive = c.kind === 'activation' || c.proposed.ticketing.state === 'active';
                const label = c.kind === 'onboard' ? 'Onboarding · ' + (c.proposed.name ?? c.templeId)
                  : ticket && toActive ? 'Switch e-ticketing on at ' + nameOf(c.templeId)
                  : ticket && c.proposed.ticketing.state === 'configuring' ? 'Open e-ticketing setup at ' + nameOf(c.templeId)
                  : c.kind === 'officer' ? (c.proposed.replaces ? 'Replace the Executive Officer at ' : 'First Executive Officer at ') + nameOf(c.templeId)
                  : c.kind === 'amendment' ? 'Change of temple details at ' + nameOf(c.templeId)
                  : 'Registry change · ' + nameOf(c.templeId);
                notify(label, c.kind === 'onboard' ? changeUrl(c.id) : c.kind === 'amendment' ? ministryProfileUrl(c.templeId) : entryUrl(c.templeId), 1,
                  { status: 'Needs your decision', action: 'Review and approve', detail: ticket ? (toActive ? 'The temple has set up tickets and prices and asks to sell. Approving switches e-ticketing on.' : 'Approving opens setup only; selling waits for a second approval.') : undefined });
              }
            }
          }, active.permissions.some(p => p === 'registry.approve' || p === 'registry.propose'));
          if (hospitality && caps.reports) read('/ministry/reports', async () => { await hospitality.reports.start(session); });
          if (upiSetup && caps.upiReadiness) read('/ministry/upi-readiness', async add => add((await upiSetup.readiness(session)).rows.filter(r => r.state !== 'ready').length,
            'Temples without a tested UPI set-up', undefined, 'Check UPI readiness', '/ministry/upi-readiness'));
          if (caps.firstHires) read(firstHiresUrl, async (add, notify) => {
            const v = await access.firstHireView(session);
            const pending = v.requests.filter(r => r.state === 'ministry' && ![r.subject,r.proposedBy,r.confirmedBy,r.eoApprovedBy].includes(v.me));
            add(pending.length, 'Staff awaiting Ministry approval', 'due', 'Review staff', firstHiresUrl);
            for (const r of pending) notify('Staff access · ' + r.name, approvalLink(firstHiresUrl,r.id));
          }, true);
          if (offerings) read('/ministry/catalogue', async (add, notify) => {
            if (caps.review) {
              const {personId} = await access.activeActor(session);
              const pending = (await offerings.queue(session, undefined)).filter(({item}) => {
                const submit = reviewOf(item).history.filter(e => e.action === 'submit').at(-1);
                return submit && submit.by !== personId;
              });
              for (const {item, temple} of pending) notify('Approve ' + item.name + ' for ' + temple.name, '/ministry/catalogue/offerings/' + encodeURIComponent(item.id), undefined,
                { status: 'Needs your decision', action: 'Review the item', detail: 'The temple sent a darshan or seva for approval. Approve it or send it back with a reason.' });
              add(pending.length, 'Offerings awaiting review');
            }
            if (caps.publish) add((await offerings.definitionsFor(session)).length, 'Definitions', 'info');
          }, caps.review);
          if (funds) {
            const load = () => funds.donations.ministryView(session, institution => funds.hundi.openingsFor(institution));
            let snapshot: ReturnType<typeof load> | undefined;
            const totals = () => snapshot ??= load();
            read('/ministry/funds', async add => {
              const { rows } = await totals();
              add(rows.reduce((n, r) => n + r.hundi.openExceptions, 0), 'Open hundi exceptions', 'urgent', 'Review exceptions');
              add(rows.reduce((n, r) => n + r.hundi.awaitingWitness, 0), 'Hundi counts awaiting witness');
              if (!active.permissions.includes('finance.oversight.read')) add(rows.reduce((n, r) => n + r.remittancesInReview, 0), 'Remittances under review');
            });
            read('/ministry/modules/finance', async add => {
              const { rows } = await totals();
              const target = '/ministry/funds#fund-totals';
              add(rows.reduce((n, r) => n + r.remittancesInReview, 0), 'Remittances under review', 'due', 'Review variances', target);
              add(rows.filter(r => r.donations.unremittedMinor > 0).length, 'Temples with unremitted donations', 'due', 'Compare totals', target);
              add(rows.reduce((n, r) => n + r.hundi.variances, 0), 'Recorded hundi variances', 'info', 'View variances', target);
            });
            const alerts = funds.alerts;
            if (alerts) read('/ministry/modules/finance', async add => {
              const { rows } = await totals();
              const escalated = await Promise.all(rows.map(r => alerts.escalated(r.temple.id)));
              add(escalated.flat().filter(a => a.status === 'open').length, 'Finance alerts to acknowledge', 'urgent', 'Review alerts', '/ministry/funds#fund-alerts');
            });
          }
          return board;
        };
        if (a === 'workload' && !b) {
          if (req.headers['x-work-scope'] !== view.workScope) return respond(res, 409, { error: 'assignment_changed' });
          const groups = [...nav];
          if (hospitality && active.permissions.some(p => ['registry.propose','registry.approve'].includes(p)))
            groups.push({ id: 'catalogue-changes', label: 'Module activation', icon: 'modules', href: '/ministry/modules' });
          return await sendWork(res, session, active.id, ministryBoard(groups), query.has('approvals'));
        }
        const help = (a === 'registry' || a === 'modules') && holdsRole(active, 'registry-operator')
          ? 'A different Ministry registry approver must review your proposal. Share its reference with the approver for your jurisdiction.'
          : (a === 'registry' || a === 'modules') && holdsRole(active, 'registry-approver')
            ? 'If the proposal is missing, ask the Ministry registry operator for its reference and check your jurisdiction.'
            : 'No reporting contact is listed here. Ask your Ministry supervisor to check the assignment and jurisdiction for this task.';
        const tasks = templeTasks(active, nav, !!hospitality);
        const globalLink = tasks.length ? '<a class="admin-return" href="/ministry#administration">← Global administration · Choose a temple</a>' : '';
        const page = (panel: Panel, drawerPanel?: Panel) => html(res, ministryShell(active, nav, current, panel.options.title, globalLink + panel.page(help, orientation(current, active)), { workScope: view.workScope, drawer: drawerPanel?.drawer(help) }));
        if (!a) {
          // Always re-resolve the active assignment. Never trust a temple from a prior session, cookie or tab.
          const has = (permission: string) => active.permissions.includes(permission);
          const scope = registry && active.permissions.some(p=>['registry.propose','registry.approve','oversight.state.read','oversight.jurisdiction.read'].includes(p))
            ? await registry.overview(session) : undefined;
          const queue = caps.review && offerings ? await offerings.queue(session) : [];
          let temples: AdminTemple[] = scope?.temples ?? [];
          if (!scope && has('finance.oversight.read') && funds) {
            temples = (await funds.donations.ministryView(session, id => funds.hundi.openingsFor(id))).rows.map(r=>r.temple);
          } else if (!scope && hospitality && caps.governance) {
            temples = (await hospitality.governance.ministryView(session)).rows.map(r=>r.temple);
          } else if (!scope && caps.review) {
            temples = [...new Map(queue.map(row=>[row.temple.id,row.temple])).values()];
          }
          const selected = temples.find(t=>t.id===query.get('manage'));
          const task = tasks.find(t=>t.id===query.get('task'));
          if (query.getAll('manage').length>1 || query.getAll('task').length>1 ||
              (query.has('manage') && !selected) || (query.has('task') && (!task || !selected))) return notFound();
          const directoryView = !task && ['guides','services'].includes(query.get('desk') ?? '');
          const bar = tasks.length ? administration(active,temples,tasks,selected,task,scope?.pending.length,directoryView) : '';
          if (directoryView && !selected) return html(res, ministryShell(active,nav,current,'Services','',view));
          if (selected) {
            const id = selected.id;
            const show = (content?: Panel | null, extra = '') => content || !task
              ? html(res,ministryShell(active,templeNavigation(id,tasks,nav),directoryView ? current : adminUrl(id, task?.id),task?.label ?? selected.name,bar + (content?.page(help, task ? orientation('/ministry/' + task.id, active) : '') ?? '') + extra,{workScope:view.workScope}))
              : notFound();
            if (!task) return show();
            if (task.id==='registry' && registry && scope) {
              const temple = await registry.temple(session,id);
              const [people, { personId }] = await Promise.all([ticketingPeople(session, temple.temple), access.activeActor(session)]);
              return show(ministryRegistryDrawer({ permissions:active.permissions,view:null,temples:[temple.temple],
                pending:scope.pending.filter(c=>c.templeId===id),jurisdictions:[selected.jurisdiction],scopeLabel:selected.name,temple,people,personId,sole:!!active.soleOfficer }));
            }
            if (task.id==='catalogue') return show(ministryCatalogueDrawer({permissions:active.permissions,view:null,definitions:[],
              queue:queue.filter(row=>row.temple.id===id),scopeLabel:selected.name,offering:null}));
            if (task.id==='funds' && funds) {
              const all = await funds.donations.ministryView(session, key=>funds.hundi.openingsFor(key));
              const rows = all.rows.filter(r=>r.temple.id===id);
              if(!rows.length) return notFound();
              const alerts = funds.alerts ? [{temple:selected.name,alerts:await funds.alerts.escalated(id)}] : [];
              return show(ministryFundsPage({...all,rows},alerts,has('finance.oversight.read')));
            }
            if (!hospitality) return notFound();
            const h = hospitality, detail = ['temples',id], filter = new URLSearchParams({temple:id});
            switch(task.id){
              case 'modules': {
                const result=await ministryModulesPage(h.moduleCatalogue,h.templeIdentity,session,filter,caps.registry ? await eticketRequests(session).catch(()=>[]) : []);
                return show(result.drawer,result.main.options.body);
              }
              case 'hospitality': {
                const all=await h.accommodation.core.ministryView(session);
                const rows=all.rows.filter(r=>r.temple.id===id);
                return rows.length ? show(ministryHospitalityPage({...all,rows})) : notFound();
              }
              case 'stores': return show((await storesMinistryPage(h,session,[],filter,id))?.main);
              case 'grievances': return show((await grievanceMinistryPage(h.grievances,session,[],id,t => access.roleHolders(session, t, grievanceRoles)))?.main);
              case 'flags': return show((await oversightMinistryPage(h,session,['flags'],filter))?.main);
              case 'governance': return show((await governanceMinistryPage(h,session,detail,id))?.drawer);
              case 'case': case 'order': case 'inspection':
                return show((await governanceMinistryPage(h,session,[task.id+'s','new'],id))?.drawer);
              case 'assets': return show((await assetsMinistryPage(h.assets,session,detail))?.drawer);
              case 'estate': return show((await estateMinistryPage(h.estate,session,detail))?.drawer);
              case 'rituals': { const r = await ritualsMinistryPage(h,session,detail,filter); return show(r?.drawer ?? r?.panel); }
              case 'institutions': { const r = await institutionalMinistryPage(h,session,detail,filter); return show(r?.panel ?? r?.drawer); }
              case 'tenders': { const r = await tendersMinistryPage(h,session,detail,filter); return show(r?.drawer ?? (detail?.length ? r?.main : undefined)); }
              case 'amenities': { const r = await amenityMinistryPage(h,session,detail,filter); return show(r?.drawer ?? (detail?.length ? r?.main : undefined)); }
              case 'heritage': { const r = await heritageMinistryPage(h,session,detail,filter); return show(r?.drawer ?? (detail?.length ? r?.main : undefined)); }
              case 'festivals': { const r = await festivalMinistryPage(h,session,detail,filter); return show(r?.panel ?? r?.drawer); }
              case 'sanitation': return show((await sanitationMinistryPage(h,session,detail,filter))?.drawer);
              default: return notFound();
            }
          }
          const search = query.get('q') ?? '';
          const today = search.trim() ? null : await ministryToday(session, m);
          const focus = today ? recommend(nav, today.waiting, new Map(), active.role, [], {}) : undefined;
          // ML-1: the sole officer sees how many decisions wait for him before anything else.
          const approvalsNow = caps.approvals ? await soleApprovals(session, m).catch(() => undefined) : undefined;
          const firstTemple = caps.onboard && !search.trim() && !temples.length;
          const welcome = firstTemple ? firstTempleWelcome(active, approvalsNow?.total ?? 0) : '';
          const waitingLine = caps.approvals && !(firstTemple && approvalsNow?.total === 0) ? await Promise.resolve(approvalsNow).then(x => { if (!x) throw new Error('approvals_unavailable'); return x; }).then(x => `<section class="approvals-banner" data-approvals-banner="${x.total}"><p><strong>${x.total ? `${x.total} ${x.total === 1 ? 'thing waits' : 'things wait'} for your approval` : 'Nothing waits for your approval'}</strong> · You are the only Ministry officer; your decision is final.</p><a class="button" href="/ministry/approvals">Open the list →</a></section>`).catch(() => '') : '';
          return html(res, ministryShell(active, nav, current, 'Overview', ministryOverview(active, caps.districts, nav, search, focus, today?.work, query.get('desk') === 'tasks', welcome + bar + waitingLine, firstTemple), view));
        }
        // ML-1: the sole Ministry officer's one list of decisions (src/ministry-approvals.ts). Each queue is read by its own service; a queue that
        // cannot be read is named, never shown as empty.
        if (a === 'approvals' && !b) {
          if (!caps.approvals) return notFound();
          return html(res, ministryShell(active, nav, current, 'Waiting for my approval', (await soleApprovals(session, m)).main, view));
        }
        // Pre-GCP batch 7 Ministry pages (src/extra-http.ts; each service authorizes).
        if (upiSetup && a === 'upi-readiness' && !b) return page((await upiReadinessPage(upiSetup, session)).main);
        if (hospitality && a === 'modules' && !b && registry && caps.registry) {
          // Temple modules with the e-ticketing requests listed too, so the operator's "Open module requests" shortcut finds them.
          const routed = await ministryModulesPage(hospitality.moduleCatalogue, hospitality.templeIdentity, session, query, await eticketRequests(session).catch(() => []),
            q => moduleCards(session, active.permissions, q, !!active.soleOfficer));
          return page(routed.main, routed.drawer);
        }
        // Reports & Analytics: the collection summary of a temple in scope as PDF or CSV (src/reports-pages.ts).
        { const r = hospitality ? /^\/ministry\/reports\/report\.(csv|pdf)$/.exec(path) : null;
          if (r) { const file = await reportFile(hospitality!.reports, session, query, r[1] as 'csv' | 'pdf', true);
            res.writeHead(200, { 'content-type': file.type, 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff', 'content-disposition': `attachment; filename="${file.filename.replace(/[^A-Za-z0-9._-]/g, '-')}"` });
            return res.end(file.body); } }
        if (hospitality) { const routed = await extraMinistryPage(hospitality, session, [a, b, c, d].map(x => x === undefined ? x : decodeURIComponent(x)), query); if (routed !== undefined) return routed ? page(routed.main, routed.drawer) : notFound(); }
        if (a === 'districts' && !c) {
          if (!oversight) return notFound();
          const temples = await oversight.list(active);
          const list = districtsPanel(active, temples, query.get('status') ?? '');
          if (!b) return page(list);
          const temple = temples.find(item => item.id === decodeURIComponent(b));
          const detail = query.get('detail');
          if (!temple || (detail && !['inspection', 'exceptions'].includes(detail))) return notFound();
          return page(list, templeDrawer(temple, detail));
        }
        if (a === 'first-hires' && !b) {
          if (!caps.firstHires) return notFound();
          const view = await access.firstHireView(session);
          const names = new Map<string, string>();
          for (const id of new Set(view.requests.map(r => r.institution))) {
            const found = registry ? await registry.temple(session, id).catch(() => null) : null;
            names.set(id, found?.temple.name ?? id);
          }
          // The temple people on each card (asked, checked, EO), by name and work mobile: read-only role-holder lookups.
          const people: Record<string, People> = {};
          for (const id of new Set(view.requests.filter(r => r.state === 'ministry').map(r => r.institution)))
            people[id] = await staffPeople(session, id);
          return page(firstHiresPage(view, id => names.get(id) ?? id, people));
        }
        if (a === 'registry' && b === 'profile' && c && !d) {
          if (!registry || !caps.registry) return notFound();
          const { temple, changes } = await registry.temple(session, decodeURIComponent(c));
          return page(templeProfileDrawer({ temple, changes, mode: 'ministry', canRequest: active.permissions.includes('registry.propose'), canDecide: active.permissions.includes('registry.approve'),
            personId: (await access.activeActor(session)).personId,
            extras: await profileExtras({ registry, access, hospitality }, session, temple, changes, new URLSearchParams(req.url?.split('?')[1]), 'ministry') }));
        }
        if (a === 'registry' && !d) {
          if (!registry || !caps.registry) return notFound();
          const overview = await registry.overview(session);
          const view = b === 'onboard' && !c ? 'onboard' : null;
          if (b && b !== 'onboard' && !((b === 'temples' || b === 'changes') && c)) return notFound();
          const temple = b === 'temples' ? await registry.temple(session, decodeURIComponent(c)) : undefined;
          if (temple && query.get('download') === 'officer-handoff') {
            const note = officerHandoffText(temple.temple, !!active.soleOfficer);
            if (!note) return notFound();
            res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store',
              'Content-Disposition': `attachment; filename="${encodeURIComponent(temple.temple.id)}-officer-handoff.txt"` });
            return res.end(note);
          }
          const people = temple ? await ticketingPeople(session, temple.temple)
            : view === 'onboard' ? await access.roleHolders(session, overview.scope.stateScope, ['registry-approver'], overview.scope.jurisdiction ?? undefined).catch(() => ({})) : undefined;
          const personId = temple ? (await access.activeActor(session)).personId : undefined;
          const rendered = ministryRegistryDrawer({
            permissions: active.permissions, view, temples: overview.temples, pending: overview.pending, jurisdictions: overview.jurisdictions,
            scopeLabel: overview.scope.stateScope + (overview.scope.jurisdiction ? ' · ' + overview.scope.jurisdiction : ''),
            temple, people, personId, sole: !!active.soleOfficer,
            change: b === 'changes' ? await registry.pendingOnboarding(session, decodeURIComponent(c)) : undefined,
          });
          return rendered ? page(rendered) : notFound();
        }
        // Pre-GCP batch 6: devotee services pages (offering revisions and re-reviews, DS rules); the services authorize and evidence.
        if (a === 'devotee' && !d) {
          if (!hospitality || !caps.devotee) return notFound();
          const panel = await devoteeMinistryPage(hospitality, session, b, c, query);
          return panel ? page(panel) : notFound();
        }
        if (a === 'catalogue' && !d) {
          if (!offerings || !caps.catalogue) return notFound();
          const reviewer = active.permissions.includes('catalogue.offering.review');
          const definitions = active.permissions.includes('catalogue.definition.publish') ? await offerings.definitionsFor(session) : [];
          if (b && !((b === 'publish' && !c) || ((b === 'definitions' || b === 'offerings') && c))) return notFound();
          const definitionId = b === 'definitions' ? decodeURIComponent(c) : null;
          const chosen = definitionId ? definitions.find(x => x.id === definitionId) : undefined;
          if (definitionId && !chosen) return notFound();
          const rendered = ministryCatalogueDrawer({
            permissions: active.permissions, view: b === 'publish' ? 'publish' : null, definitions, queue: reviewer ? await offerings.queue(session, b === 'offerings' ? decodeURIComponent(c) : undefined) : [],
            scopeLabel: active.institution + (active.jurisdiction ? ' · ' + active.jurisdiction : ''), offering: b === 'offerings' ? decodeURIComponent(c) : null,
            definition: chosen ? { definition: chosen, versions: await offerings.versions(chosen.id) } : undefined,
          });
          if (!rendered) return notFound();
          const offeringId = b === 'offerings' ? decodeURIComponent(c) : null;
          if (offeringId && reviewer) {
            const entry = (await offerings.queue(session, offeringId)).find(q => q.item.id === offeringId);
            if (entry) {
              const people = await access.roleHolders(session, entry.temple.id, ['executive-officer', 'ticketing-administrator', 'ticketing-supervisor']).catch(() => ({}));
              const status = reviewOf(entry.item).status;
              return page(guided(rendered, reviewGuide(entry.item.name, entry.temple.name, status === 'submitted', reviewLabel[status] ?? status), people));
            }
          }
          if (!b && reviewer) {
            const q = await offerings.queue(session, undefined);
            return page(guided(rendered, reviewQueueGuide(q.filter(x => reviewOf(x.item).status === 'submitted').map(x => ({ id: x.item.id, name: x.item.name, temple: x.temple.name }))), {}));
          }
          return page(rendered);
        }
        if (a === 'funds' && !b) {
          if (!funds || !caps.funds) return notFound();
          const view = await funds.donations.ministryView(session, institution => funds.hundi.openingsFor(institution));
          const escalated = funds.alerts ? await Promise.all(view.rows.map(async r => ({ temple: r.temple.name, alerts: await funds.alerts!.escalated(r.temple.id) }))) : [];
          const peopleFor = Object.fromEntries(await Promise.all(view.rows.slice(0, 50).map(async r => [r.temple.id, await fundPeople(session, { id: r.temple.id, stateScope: view.scope.stateScope, jurisdiction: r.temple.jurisdiction })] as const)));
          const dcWaiting = funds.online ? await funds.online.waitingForDc(session).catch(() => []) : [];
          const dcCards = onlineDcCards(dcWaiting.map(o => ({ ...o, templeName: view.rows.find(r => r.temple.id === o.institution)?.temple.name })), Object.assign({}, ...Object.values(peopleFor)));
          const ministryHtml = ministryFundsPage(view, escalated, active.permissions.includes('finance.oversight.read'), peopleFor);
          return page(dcCards ? new Panel({ ...ministryHtml.options, body: ministryHtml.options.body.replace('<div class="fund-temples">', dcCards + '<div class="fund-temples">') }) : ministryHtml);
        }
        if (a === 'hospitality' && b === 'rules') {
          if (!hospitality || !caps.hospitality) return notFound();
          const routed = await hospitalityMinistryPage(hospitality, session, [c, d].map(x => x === undefined ? x : decodeURIComponent(x)), query);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'grievances' && !d) {
          if (!hospitality || !caps.grievances) return notFound();
          const routed = await grievanceMinistryPage(hospitality.grievances, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), undefined,
            t => access.roleHolders(session, t, grievanceRoles));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'rituals' && !d) {
          if (!hospitality || !caps.rituals) return notFound();
          // Names on the Ministry ritual screens: the temple's Executive Officer (never priests) and the registry officers who act on the panchanga.
          const routed = await ritualsMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, {
            eo: async id => (await access.roleHolders(session, id, ['executive-officer']).catch(() => ({} as Record<string, never[]>)))['executive-officer']?.[0],
            roster: ritualPeople(await access.roleHolders(session, active.institution, ritualMinistryRoles, active.jurisdiction ?? undefined).catch(() => ({}))),
            districts: registry ? async () => (await registry.overview(session)).jurisdictions : undefined });
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'governance' && !d) {
          if (!hospitality || !caps.governance) return notFound();
          const routed = await governanceMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), undefined, await governanceUi(session, active));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'institutions' && !d) {
          if (!hospitality || !caps.institutions) return notFound();
          const routed = await institutionalMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query,
            roles => access.roleHolders(session, active.institution, roles, active.jurisdiction).catch(() => ({})));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'oversight' && !d) {
          if (!hospitality || !caps.oversight) return notFound();
          const routed = await oversightMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, oversightPeople(session, active.institution, active.permissions));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'tenders') {
          if (!hospitality || !caps.tenders) return notFound();
          // Registry operators and approvers by name and work mobile for the module switch rows (read-only roster lookup).
          const people = await access.roleHolders(session, active.institution, ['registry-operator', 'registry-approver'], active.jurisdiction).catch(() => ({}));
          const routed = await tendersMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, people);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'amenities' && !d) {
          if (!hospitality || !caps.amenities) return notFound();
          // Each temple's Executive Officer, by name and work mobile, for the redesigned cards (read-only roster lookups).
          const contacts = async (ids: string[]) => Object.fromEntries(await Promise.all(ids.slice(0, 60).map(async id => [id, await access.roleHolders(session, id, ['executive-officer']).catch(() => ({}))] as const)));
          const routed = await amenityMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query, contacts);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'heritage' && !d) {
          if (!hospitality || !caps.heritage) return notFound();
          const routed = await heritageMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'festivals' && !d) {
          if (!hospitality || !caps.festivals) return notFound();
          const routed = await festivalMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'sanitation' && !d) {
          if (!hospitality || !caps.sanitation) return notFound();
          const routed = await sanitationMinistryPage(hospitality, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), query);
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'estate' && !d) {
          if (!hospitality || !caps.estate) return notFound();
          const routed = await estateMinistryPage(hospitality.estate, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), t => access.roleHolders(session, t, ['executive-officer', 'accountant']));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'assets' && !d) {
          if (!hospitality || !caps.assets) return notFound();
          const routed = await assetsMinistryPage(hospitality.assets, session, [b, c].map(x => x === undefined ? x : decodeURIComponent(x)), id => access.roleHolders(session, id, ['executive-officer']));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'stores' && !c) {
          if (!hospitality || !caps.stores) return notFound();
          const routed = await storesMinistryPage(hospitality, session, [b], query, undefined, id => access.roleHolders(session, id, ['executive-officer']));
          if (!routed) return notFound();
          return page(routed.main, routed.drawer);
        }
        if (a === 'hospitality' && !b) {
          if (!hospitality || !caps.hospitality) return notFound();
          const stayWaiting = await hospitality.stayGovernance.dcQueue(session).catch(error => { console.error('dc_stay_queue_failed', String(error?.message ?? error).slice(0, 200)); return []; });
          const main = ministryHospitalityPage(await hospitality.accommodation.core.ministryView(session));
          const dash = await hospitality.reports.stayDashboard(session).catch(() => null);
          const food = await hospitality.reports.foodDashboard(session).catch(() => null);
          const stores = await hospitality.reports.storesDashboard(session).catch(() => null);
          const rituals = await hospitality.reports.ritualDashboard(session).catch(() => null);
          const heritageDash = await hospitality.heritageReports?.dashboard(session).catch(() => null);
          const top = (dash ? dcStayDashboard(dash) : '') + (food?.temples.length ? `<div data-food-dashboard>${foodDashHtml(food.temples)}</div>` : '') + (stores?.temples.length && stores.level === 'jurisdiction' ? `<div data-stores-dashboard>${storesDashHtml(stores.temples)}</div>` : '') + (rituals?.temples.length && rituals.level === 'jurisdiction' ? `<div data-ritual-dashboard>${ritualDashHtml(rituals.temples)}</div>` : '') + (heritageDash?.temples.length && heritageDash.level === 'jurisdiction' ? `<div data-heritage-dashboard>${heritageDashHtml(heritageDash.temples, 'jurisdiction')}</div>` : '') + dcStayCards(stayWaiting, { people: {}, eoFinal: false });
          return page(top ? buildPanel({ ...main.options, body: `<div class="acc-page">${top}</div>` + (main.options.body ?? '') }) : main);
        }
        if (a === 'modules' && b && !c) {
          const link = nav.find(g => g.id === 'modules')?.links?.find(l => l.href === path);
          if (!link) return notFound();
          const board = ministryBoard([{ id: 'modules', label: link.label, icon: 'modules', links: [link] }]);
          const result = await board.collect();
          if ((await access.profile(session)).active?.id !== active.id) return respond(res, 409, { error: 'assignment_changed' });
          const rendered = modulePanel(active, b, result);
          return rendered ? page(rendered) : notFound();
        }
        if (a === 'access' && !c) {
          const profile = { ...active, permissions: active.permissions } as Parameters<typeof accessPanel>[0];
          if (!b) return page(accessPanel(profile, scopeOf(active), 'ministry'));
          const area = decodeURIComponent(b);
          const areaPage = areaPanel(profile, area, scopeOf(active), 'ministry');
          if (!areaPage) return notFound();
          const permission = query.get('permission');
          if (!permission) return page(areaPage);
          const detail = permissionPanel(profile, area, permission, 'ministry');
          return detail ? page(areaPage, detail) : notFound();
        }
        return notFound();
      }
      // Audit lineage of one booking and the reporting reconciliation, for an auditor of that temple (same scope rule as the audit pack).
      if (req.method === 'GET' && deviceAdmin && path === '/v1/devices') return respond(res, 200, await deviceAdmin.overview(session));
      if (req.method === 'GET' && gateDevices && path === '/v1/gate-devices') return respond(res, 200, await gateDevices.overview(session));
      if (req.method === 'GET' && evidence && (path === '/v1/audit/lineage' || path === '/audit/lineage' || path === '/v1/audit/reporting')) {
        const read = await auditRead(access, evidence, session, 'audit.read');
        const query = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/audit/lineage' && !query.get('receipt')) return html(res, await auditShell(session, req.url ?? path, lineageLookup(read.active!.institution)));
        const mart = reporting ? await reporting.rows().catch(() => null) : null;
        const totals = mart && read.active ? martTotals(read.visible, mart, read.active.institution) : null;
        if (path === '/v1/audit/reporting') return respond(res, 200, { chainOk: read.chain.ok, totals, martConnected: !!mart });
        const trace = traceReceipt(read.visible, query.get('receipt') ?? '', mart ?? undefined);
        if (!trace) {
          if (path === '/audit/lineage') return html(res, await auditShell(session, req.url ?? path, lineageLookup(read.active!.institution, true)), 404);
          return respond(res, 404, { error: 'not_found' });
        }
        if (path === '/v1/audit/lineage') return respond(res, 200, { chainOk: read.chain.ok, trace, totals });
        return html(res, await auditShell(session, req.url ?? path, lineagePage(read.active!.institution, read.chain.ok, trace, totals)));
      }
      if (req.method === 'GET' && evidence && funds && (path === '/audit/funds' || path === '/v1/audit/funds')) {
        const read = await auditRead(access, evidence, session, 'audit.read');
        const ref = (new URLSearchParams(req.url?.split('?')[1]).get('ref') ?? '').slice(0, 80);
        const trace = ref ? traceFund(read.visible, ref) : null;
        if (path === '/v1/audit/funds') return trace ? respond(res, 200, { chainOk: read.chain.ok, trace }) : respond(res, 404, { error: 'not_found' });
        return html(res, await auditShell(session, req.url ?? path, fundsLineagePage(read.active!.institution, read.chain.ok, trace, ref)), ref && !trace ? 404 : 200);
      }
      // Calendar and ritual fulfilment JSON reads (the service authorizes and scopes).
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/staffing')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const sf = hospitality.staffing;
        if (path === '/v1/staffing') { const { place: _place, ...v } = await sf.overview(session); return respond(res, 200, v); }
        if (path === '/v1/staffing/budget') return respond(res, 200, await sf.budgetView(session, q.get('id') ?? ''));
        if (path === '/v1/staffing/payroll/file') {
          const file = await sf.payrollFile(session, q.get('id') ?? '');
          res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="payroll-${file.number.replace(/[^A-Za-z0-9-]/g, '-')}.csv"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
          return res.end(file.csv);
        }
        return respond(res, 404, { error: 'not_found' });
      }
      // Government oversight reads (module 18; JSON; the services authorize, scope and audit each read).
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/oversight')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const ov = hospitality;
        if (path === '/v1/oversight') return respond(res, 200, await ov.oversightViews.board(session));
        if (path === '/v1/oversight/dashboard') return respond(res, 200, await ov.oversightViews.dashboard(session));
        if (path === '/v1/oversight/flags') return respond(res, 200, await ov.oversightViews.list(session, Object.fromEntries(flagQueryKeys.map(x => [x, q.get(x)]))));
        if (path === '/v1/oversight/flag') return respond(res, 200, await ov.oversightViews.detail(session, q.get('id') ?? ''));
        if (path === '/v1/oversight/choices') return respond(res, 200, await ov.oversightViews.choices(session, q.get('flag') ?? ''));
        if (path === '/v1/oversight/visits') return respond(res, 200, await ov.oversightViews.myVisits(session));
        if (path === '/v1/oversight/visit') return respond(res, 200, await ov.oversightViews.visit(session, q.get('id') ?? ''));
        if (path === '/v1/oversight/notifications') return respond(res, 200, await ov.oversight.inbox(session));
        if (path === '/v1/oversight/exports') return respond(res, 200, await ov.oversightExports.list(session));
        if (path === '/v1/oversight/export') return respond(res, 200, await ov.oversightExports.detail(session, q.get('id') ?? ''));
        if (path === '/v1/oversight/exports/download') {
          const file = await ov.oversightExports.download(session, q.get('id') ?? '');
          res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${file.filename.replace(/[^A-Za-z0-9._-]/g, '-')}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-export-sha256': file.sha256 });
          return res.end(file.content);
        }
        { const body = await extraJson(ov, session, path, q); if (body !== undefined) return respond(res, 200, body); }
        return respond(res, 404, { error: 'not_found' });
      }
      // Staff & Governance reads (module 17; JSON; the service authorizes, scopes and audits each read).
      if (req.method === 'GET' && hospitality && (path === '/v1/governance' || path?.startsWith('/v1/governance/') || path?.startsWith('/v1/ministry/governance'))) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const gv = hospitality.governance, id = q.get('id') ?? '';
        if (path === '/v1/governance') { const { place: _place, ...v } = await gv.overview(session); return respond(res, 200, v); }
        if (path === '/v1/governance/case') return respond(res, 200, await gv.caseDetail(session, id));
        if (path === '/v1/governance/court-order') return respond(res, 200, await gv.courtOrder(session, id));
        if (path === '/v1/governance/direction') return respond(res, 200, await gv.direction(session, id));
        if (path === '/v1/governance/resolution') return respond(res, 200, await gv.resolution(session, id));
        if (path === '/v1/governance/meeting') return respond(res, 200, await gv.meeting(session, id));
        if (path === '/v1/governance/finding') return respond(res, 200, await gv.finding(session, id));
        if (path === '/v1/governance/inspection') return respond(res, 200, await gv.inspection(session, id));
        if (path === '/v1/governance/committee') return respond(res, 200, await gv.committee(session, id));
        if (path === '/v1/governance/choices') return respond(res, 200, await gv.choices(session, { temple: q.get('temple') }));
        if (path === '/v1/governance/notifications') return respond(res, 200, await gv.inbox(session));
        if (path === '/v1/ministry/governance') return respond(res, 200, await gv.ministryView(session));
        if (path === '/v1/ministry/governance/cases') return respond(res, 200, await gv.caseWork(session));
        if (path === '/v1/ministry/governance/temple') return respond(res, 200, await gv.ministryTemple(session, q.get('temple') ?? ''));
        return respond(res, 404, { error: 'not_found' });
      }
      // Jewellery and heritage reads (JSON; the services authorize, scope and audit each read).
      if (req.method === 'GET' && hospitality?.heritageOps && path?.startsWith('/v1/heritage')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const ho = hospitality.heritageOps;
        if (path === '/v1/heritage') return respond(res, 200, await ho.overview(session));
        if (path === '/v1/heritage/item') return respond(res, 200, await ho.item(session, q.get('id') ?? ''));
        const kind = q.get('kind');
        if (path === '/v1/heritage/detail' && (kind === 'issue' || kind === 'inspection' || kind === 'discrepancy' || kind === 'coverage' || kind === 'incident')) return respond(res, 200, await ho.detail(session, kind, q.get('id') ?? ''));
        if (path === '/v1/heritage/choices') return respond(res, 200, await ho.choices(session));
        if (path === '/v1/heritage/notifications') return respond(res, 200, await ho.notifications(session));
      }
      if (req.method === 'GET' && hospitality?.heritageOps && path?.startsWith('/v1/ministry/heritage')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/ministry/heritage') return respond(res, 200, await hospitality.heritageOps.ministryView(session));
        if (path === '/v1/ministry/heritage/temple') return respond(res, 200, await hospitality.heritageOps.ministryTemple(session, q.get('id') ?? ''));
      }
      // Festival control reads (JSON; the services authorize, scope and audit each read) and the public festival page (published notices, shuttles, accessible routes).
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/festival')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const fo = hospitality.festivalOps;
        if (path === '/v1/festival') { const { place: _place, ...v } = await hospitality.festival.overview(session); return respond(res, 200, v); }
        if (path === '/v1/festival/detail') return respond(res, 200, await fo.detail(session, q.get('id') ?? ''));
        if (path === '/v1/festival/choices') return respond(res, 200, await hospitality.festival.choices(session));
        if (path === '/v1/festival/notifications') return respond(res, 200, await fo.notifications(session));
        if (path === '/v1/festival/review') return respond(res, 200, await hospitality.festivalReview.review(session, q.get('id') ?? ''));
      }
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/institutional')) {
        const q = new URLSearchParams(req.url?.split('?')[1]), id = q.get('id') ?? '', h = hospitality;
        const routes: Record<string, () => Promise<object>> = {
          '/v1/institutional': () => h.institutional.overview(session), '/v1/institutional/cards': () => h.institutional.cards(session),
          '/v1/institutional/mantapa': () => h.mantapa.overview(session, { from: q.get('from'), to: q.get('to') }), '/v1/institutional/halls': () => h.mantapa.hall(session, id), '/v1/institutional/programmes': () => h.mantapa.programme(session, id),
          '/v1/institutional/publications': () => id ? h.content.publication(session, id) : h.content.publications(session),
          '/v1/institutional/affiliates': () => id ? h.content.affiliate(session, id) : h.content.affiliates(session),
          '/v1/institutional/education': () => h.education.overview(session), '/v1/institutional/courses': () => h.education.course(session, id),
          '/v1/institutional/goshala': () => h.goshala.overview(session), '/v1/institutional/animals': () => h.goshala.animal(session, id),
          '/v1/institutional/scholarships': () => h.scholarships.overview(session), '/v1/institutional/schemes': () => h.scholarships.scheme(session, id), '/v1/institutional/applications': () => h.scholarships.application(session, id),
        };
        if (path && Object.hasOwn(routes, path)) return respond(res, 200, await routes[path]());
      }
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/ministry/institutions')) {
        if (path === '/v1/ministry/institutions') return respond(res, 200, await hospitality.institutional.ministryView(session));
        if (path === '/v1/ministry/institutions/temple') return respond(res, 200, await hospitality.institutional.ministryTemple(session, new URLSearchParams(req.url?.split('?')[1]).get('id') ?? ''));
      }
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/ministry/festival')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/ministry/festivals') return respond(res, 200, await hospitality.festivalOps.ministryView(session));
        if (path === '/v1/ministry/festivals/temple') return respond(res, 200, await hospitality.festivalOps.ministryTemple(session, q.get('id') ?? ''));
      }
      // Tenders, contracts and works reads (JSON; the services authorize, scope and audit each read).
      if (req.method === 'GET' && hospitality && (path?.startsWith('/v1/tenders') || path?.startsWith('/v1/works') || path?.startsWith('/v1/ministry/tenders'))) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/tenders') return respond(res, 200, await hospitality.tenders.overview(session));
        if (path === '/v1/tenders/detail') return respond(res, 200, await hospitality.tenders.detail(session, q.get('id') ?? ''));
        if (path === '/v1/tenders/vendor') return respond(res, 200, await hospitality.tenders.vendor(session, q.get('id') ?? ''));
        if (path === '/v1/works/contract') return respond(res, 200, await hospitality.works.contractView(session, q.get('id') ?? ''));
        if (path === '/v1/ministry/tenders') return respond(res, 200, await hospitality.tenders.ministryView(session));
        if (path === '/v1/ministry/tenders/temple') return respond(res, 200, await hospitality.tenders.ministryTemple(session, q.get('id') ?? ''));
      }
      // Pilgrim amenities reads (JSON; the services authorize, scope and audit each read).
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/amenities')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const ao = hospitality.amenityOps;
        if (path === '/v1/amenities') { const { place: _place, temple, ...v } = await ao.overview(session); return respond(res, 200, { ...v, temple: { id: temple.id, name: temple.name, registryCode: temple.registryCode } }); }
        if (path === '/v1/amenities/point') return respond(res, 200, await ao.point(session, q.get('id') ?? '', { issued: q.get('issued'), day: q.get('day') }));
        if (path === '/v1/amenities/choices') return respond(res, 200, await ao.choices(session));
      }
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/ministry/amenities')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/ministry/amenities') return respond(res, 200, await hospitality.amenityOps.ministryView(session));
        if (path === '/v1/ministry/amenities/temple') return respond(res, 200, await hospitality.amenityOps.ministryTemple(session, q.get('id') ?? ''));
      }
      // Cleanliness and sanitation reads (JSON; the services authorize and audit each read).
      if (req.method === 'GET' && hospitality && (path?.startsWith('/v1/sanitation') || path?.startsWith('/v1/ministry/sanitation') || path === '/v1/dev/sanitation-simulator/sms')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const sn = hospitality!.sanitation;
        if (path === '/v1/sanitation') { const { place: _place, ...v } = await sn.overview(session, { from: q.get('from') ?? undefined, days: q.get('days') ?? undefined }); return respond(res, 200, v); }
        if (path === '/v1/sanitation/round') return respond(res, 200, await sn.round(session, q.get('id') ?? ''));
        if (path === '/v1/sanitation/action') return respond(res, 200, await sn.action(session, q.get('id') ?? ''));
        if (path === '/v1/sanitation/area') return respond(res, 200, await sn.area(session, q.get('id') ?? ''));
        if (path === '/v1/sanitation/checklist') return respond(res, 200, await sn.checklist(session, q.get('id') ?? ''));
        if (path === '/v1/sanitation/choices') return respond(res, 200, await sn.choices(session));
        if (path === '/v1/sanitation/notifications') return respond(res, 200, await sn.notifications(session));
        if (path === '/v1/sanitation/report') return respond(res, 200, await sn.report(session, { from: q.get('from'), to: q.get('to') }));
        if (path === '/v1/sanitation/contracts') return respond(res, 200, await hospitality!.sanitationContracts.overview(session));
        if (path === '/v1/sanitation/invoice') return respond(res, 200, await hospitality!.sanitationContracts.invoiceDetail(session, q.get('id') ?? ''));
        if (path === '/v1/sanitation/stock') return respond(res, 200, await hospitality!.sanitationStock.overview(session));
        if (path === '/v1/sanitation/stock/item') return respond(res, 200, await hospitality!.sanitationStock.item(session, q.get('id') ?? ''));
        if (path === '/v1/sanitation/stock/round') return respond(res, 200, await hospitality!.sanitationStock.roundStock(session, q.get('id') ?? ''));
        if (path === '/v1/sanitation/sensors') return respond(res, 200, await hospitality!.sanitationSensors.overview(session));
        if (path === '/v1/sanitation/sensor') return respond(res, 200, await hospitality!.sanitationSensors.detail(session, q.get('id') ?? ''));
        // Local development only: the synthetic messages the local SMS provider accepted for this temple (what a provider console would show).
        if (path === '/v1/dev/sanitation-simulator/sms' && hospitality!.sanitationSimulators) {
          const { temple } = await hospitality!.sanitationSensors.overview(session);   // temple readers only
          return respond(res, 200, { messages: hospitality!.sanitationSimulators.sms.inspect(temple.id), payments: [...hospitality!.sanitationSimulators.payout.payments.values()].filter(p => p.narration.includes(' ' + temple.registryCode + '/')) });
        }
        if (path === '/v1/sanitation/shifts') return respond(res, 200, await hospitality!.sanitationShifts.roster(session, q.get('day') ?? undefined));
        if (path === '/v1/sanitation/materials') return respond(res, 200, q.get('id') ? await hospitality!.sanitationMaterials.reconcile(session, q.get('id') ?? '') : await hospitality!.sanitationMaterials.list(session));
        if (path === '/v1/sanitation/registers') return respond(res, 200, await hospitality!.sanitationRegisters.list(session, q.get('kind') ?? undefined, q.get('status') ?? undefined));
        if (path === '/v1/sanitation/reports') return respond(res, 200, await hospitality!.sanitationReports.list(session));
        if (path === '/v1/ministry/sanitation') return respond(res, 200, await sn.ministryView(session));
        if (path === '/v1/ministry/sanitation/temple') return respond(res, 200, await sn.ministryTemple(session, q.get('temple') ?? ''));
        return respond(res, 404, { error: 'not_found' });
      }
      if (req.method === 'GET' && hospitality && (path === '/v1/rituals' || path === '/v1/rituals/occurrence' || path === '/v1/rituals/occurrence/bookings' || path === '/v1/rituals/prasada' || path === '/v1/rituals/leaves' || path === '/v1/rituals/series/pending' || path === '/v1/rituals/concessions' || path === '/v1/rituals/leave/affected' || path === '/v1/rituals/materials' || path === '/v1/rituals/materials/view' || path === '/v1/rituals/series' || path === '/v1/ministry/rituals' || path === '/v1/ministry/rituals/temple' || path === '/v1/rituals/notifications' || path === '/v1/rituals/reconciliation' || path === '/v1/rituals/sources' || path === '/v1/rituals/source' || path === '/v1/rituals/qualifications')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/rituals') { const { place: _place, ...v } = await hospitality.rituals.overview(session, { from: q.get('from') ?? undefined, days: q.get('days') ?? undefined }); return respond(res, 200, v); }
        if (path === '/v1/rituals/occurrence') return respond(res, 200, await hospitality.rituals.occurrence(session, q.get('id') ?? ''));
        if (path === '/v1/rituals/materials/view') return respond(res, 200, await hospitality.ritualMaterials.view(session, q.get('id') ?? ''));
        if (path === '/v1/rituals/materials') return respond(res, 200, await hospitality.ritualMaterials.reconcile(session, q.get('id') ?? ''));
        if (path === '/v1/rituals/occurrence/bookings') return respond(res, 200, await hospitality.ritualLifecycle.bookingsOfOccurrence(session, q.get('id') ?? ''));
        if (path === '/v1/rituals/concessions') return respond(res, 200, await hospitality.ritualConcessions.list(session, q.get('occurrence') ?? undefined));
        if (path === '/v1/rituals/series/pending') return respond(res, 200, await hospitality.ritualLifecycle.pendingSeries(session));
        if (path === '/v1/rituals/leaves') return respond(res, 200, await hospitality.ritualLeave.list(session));
        if (path === '/v1/rituals/leave/affected') return respond(res, 200, await hospitality.ritualLeave.affected(session, q.get('id') ?? ''));
        if (path === '/v1/rituals/prasada') return respond(res, 200, await hospitality.ritualPrasada.ofOccurrence(session, q.get('occurrence') ?? ''));
        if (path === '/v1/rituals/series') return respond(res, 200, await hospitality.rituals.series(session, q.get('id') ?? ''));
        if (path === '/v1/ministry/rituals') return respond(res, 200, await hospitality.rituals.ministryView(session));
        if (path === '/v1/rituals/notifications') return respond(res, 200, await hospitality.rituals.notifications(session));
        if (path === '/v1/rituals/reconciliation') return respond(res, 200, await hospitality.rituals.reconciliation(session, { from: q.get('from'), to: q.get('to') }));
        if (path === '/v1/rituals/sources') return respond(res, 200, await hospitality.rituals.config.sources(session));
        if (path === '/v1/rituals/source') return respond(res, 200, await hospitality.rituals.config.source(session, q.get('id') ?? ''));
        if (path === '/v1/rituals/qualifications') return respond(res, 200, await hospitality.rituals.config.qualifications(session));
        return respond(res, 200, await hospitality.rituals.ministryTemple(session, q.get('temple') ?? ''));
      }
      // Temple property and lease revenue JSON reads (the service authorizes and scopes).
      if (req.method === 'GET' && hospitality && (path === '/v1/grievances' || path === '/v1/grievances/case' || path === '/v1/ministry/grievances' || path === '/v1/ministry/grievances/case')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/grievances') { const { place: _place, ...v } = await hospitality.grievances.overview(session); return respond(res, 200, v); }
        if (path === '/v1/grievances/case') return respond(res, 200, await hospitality.grievances.caseDetail(session, q.get('id') ?? '', { contact: q.get('contact') === '1' }));
        if (path === '/v1/ministry/grievances') return respond(res, 200, await hospitality.grievances.ministryView(session));
        return respond(res, 200, await hospitality.grievances.ministryCase(session, q.get('id') ?? ''));
      }
      // Pre-GCP batch 5: module 9 lease lifecycle and revenue office, module 10 devotee support reads (src/estate-http.ts, src/grievance-support-http.ts).
      if (req.method === 'GET' && hospitality && (path?.startsWith('/v1/estate/') || path?.startsWith('/v1/grievances/support'))) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        const v = await estateReads(hospitality, session, path!, q) ?? await supportReads(hospitality, session, path!, q);
        if (v && '__file' in v) {
          // Attachments and approved exports: served as a download, never rendered by the browser.
          const f = (v as { __file: { name: string; contentType: string; content: Buffer } }).__file;
          res.writeHead(200, { 'Content-Type': f.contentType, 'Content-Length': f.content.length, 'Content-Disposition': `attachment; filename="${f.name.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
            'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'no-store' });
          return res.end(f.content);
        }
        if (v) return respond(res, 200, v);
      }
      if (req.method === 'GET' && hospitality && (path === '/v1/estate' || path === '/v1/estate/property' || path === '/v1/estate/lease' || path === '/v1/estate/demand'
        || path === '/v1/estate/reconciliation' || path === '/v1/ministry/estate' || path === '/v1/ministry/estate/temple')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/estate') { const { place: _place, ...v } = await hospitality.estate.overview(session); return respond(res, 200, v); }
        if (path === '/v1/estate/property') return respond(res, 200, await hospitality.estate.property(session, q.get('id') ?? ''));
        if (path === '/v1/estate/lease') return respond(res, 200, await hospitality.estate.lease(session, q.get('id') ?? ''));
        if (path === '/v1/estate/demand') return respond(res, 200, await hospitality.estate.demand(session, q.get('id') ?? ''));
        if (path === '/v1/estate/reconciliation') return respond(res, 200, await hospitality.estate.reconciliation(session));
        if (path === '/v1/ministry/estate') return respond(res, 200, await hospitality.estate.ministryView(session));
        return respond(res, 200, await hospitality.estate.ministryTemple(session, q.get('temple') ?? ''));
      }
      // Pre-GCP batch 7 JSON reads (src/extra-http.ts; each service authorizes and scopes).
      if (req.method === 'GET' && hospitality && path?.startsWith('/v1/')) {
        const body = await extraJson(hospitality, session, path, new URLSearchParams(req.url?.split('?')[1]));
        if (body !== undefined) return respond(res, 200, body);
      }
      // Asset register and maintenance JSON reads (the service authorizes and scopes).
      if (req.method === 'GET' && hospitality && (path === '/v1/assets' || path === '/v1/assets/asset' || path === '/v1/assets/work-order' || path === '/v1/ministry/assets' || path === '/v1/ministry/assets/temple')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/assets') { const { place: _place, ...v } = await hospitality.assets.overview(session); return respond(res, 200, v); }
        if (path === '/v1/assets/asset') return respond(res, 200, await hospitality.assets.asset(session, q.get('id') ?? ''));
        if (path === '/v1/assets/work-order') return respond(res, 200, await hospitality.assets.workOrder(session, q.get('id') ?? ''));
        if (path === '/v1/ministry/assets') return respond(res, 200, await hospitality.assets.ministryView(session));
        return respond(res, 200, await hospitality.assets.ministryTemple(session, q.get('temple') ?? ''));
      }
      // Procurement and stores JSON reads (the service authorizes and scopes: own temple, or the Ministry assignment's scope).
      // Pre-GCP batch 4: procurement board and one order with its lineage.
      if (req.method === 'GET' && hospitality && (path === '/v1/procurement' || path === '/v1/procurement/order' || path === '/v1/procurement/market' || path === '/v1/procurement/tender-controls' || path === '/v1/maintenance/bills')) {
        const q = new URL(req.url ?? '/', 'http://localhost').searchParams;
        if (path === '/v1/procurement') return respond(res, 200, await hospitality.procurement.overview(session));
        if (path === '/v1/procurement/market') return respond(res, 200, await hospitality.tenderMarket.view(session));
        if (path === '/v1/maintenance/bills') return respond(res, 200, await hospitality.maintenanceBills.view(session));
        if (path === '/v1/procurement/tender-controls') return respond(res, 200, await hospitality.tenderControls.view(session, q.get('tender') ?? ''));
        return respond(res, 200, await hospitality.procurement.order(session, q.get('id') ?? ''));
      }
      if (req.method === 'GET' && hospitality && path === '/v1/procurement/vendor-payments') return respond(res, 200, await hospitality.vendorPayments.view(session));
      if (req.method === 'GET' && hospitality && (path === '/v1/stores/ledger' || path === '/v1/stores/material' || path === '/v1/stores/opening' || path === '/v1/stores/convert')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/stores/ledger') return respond(res, 200, await hospitality.storesLedger.ledger(session, { ingredient: q.get('ingredient') }));
        if (path === '/v1/stores/material') return respond(res, 200, await hospitality.storesLedger.reconcileMaterial(session, q.get('id') ?? ''));
        if (path === '/v1/stores/convert') return respond(res, 200, await hospitality.storesLedger.convert(session, { item: q.get('item'), unit: q.get('unit'), quantity: q.get('quantity') }));
        return respond(res, 200, await hospitality.storesLedger.openingReport(session));
      }
      if (req.method === 'GET' && hospitality && (path === '/v1/stores' || path === '/v1/stores/lineage' || path === '/v1/ministry/stores')) {
        const q = new URLSearchParams(req.url?.split('?')[1]);
        if (path === '/v1/stores') return respond(res, 200, await hospitality.stores.overview(session));
        if (path === '/v1/ministry/stores') return respond(res, 200, await hospitality.stores.ministryView(session));
        return respond(res, 200, await hospitality.stores.lineage(session, { ref: q.get('ref'), temple: q.get('temple') }));
      }
      if (req.method === 'GET' && evidence && hospitality && (path === '/audit/hospitality' || path === '/v1/audit/hospitality')) {
        const read = await auditRead(access, evidence, session, 'audit.read');
        const ref = (new URLSearchParams(req.url?.split('?')[1]).get('ref') ?? '').slice(0, 80);
        const trace = ref ? traceHospitality(read.visible, ref) : null;
        if (path === '/v1/audit/hospitality') return trace ? respond(res, 200, { chainOk: read.chain.ok, trace }) : respond(res, 404, { error: 'not_found' });
        return html(res, await auditShell(session, req.url ?? path, hospitalityLineagePage(read.active!.institution, read.chain.ok, trace, ref)), ref && !trace ? 404 : 200);
      }
      if (req.method === 'POST' && reporting?.dev && (path === '/v1/dev/mart/forward' || path === '/v1/dev/mart/replay')) {
        await access.profile(session);   // a signed-in session only; demo-only controls
        const body = await json(req);
        return respond(res, 200, path === '/v1/dev/mart/forward' ? await reporting.dev.forward(typeof body.failNext === 'number' ? body.failNext : 0) : { replayMarked: await reporting.dev.replay() });
      }
      if (req.method === 'GET' && evidence && (path === '/audit' || path === '/v1/audit/events' || path === '/v1/audit/pack')) {
        const read = await auditRead(access, evidence, session, path === '/v1/audit/pack' ? 'audit.export' : 'audit.read');
        if (path === '/v1/audit/pack') {
          const pack = auditPack(read, new Date(), access.policy());
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="audit-pack.json"', 'x-content-type-options': 'nosniff' });
          return res.end(JSON.stringify(pack));
        }
        if (path === '/v1/audit/events') return respond(res, 200, { chainOk: read.chain.ok, events: read.visible });
        const query = new URLSearchParams(req.url?.split('?')[1]);
        const selected = query.get('event');
        const filters = { outcome: query.get('outcome') ?? undefined, action: query.get('action')?.slice(0, 80) || undefined, actor: query.get('actor')?.slice(0, 80) || undefined };
        const rendered = auditPage(read, selected === null ? null : Number(selected), filters);
        if (rendered === null) return respond(res, 404, { error: 'not_found' });
        return html(res, await auditShell(session, req.url ?? path, rendered.panel, rendered.drawer));
      }
      // Readiness: dependencies (database, evidence indexes) answer. /healthz stays a pure liveness probe.
      if (req.method === 'GET' && path === '/readyz') {
        const ok = ready ? await ready().catch(() => false) : true;
        return respond(res, ok ? 200 : 503, { ready: ok });
      }
      if (req.method === 'GET' && path === '/healthz') return respond(res, 200, { ok: true });
      if (req.method === 'GET' && path === '/internal/outbox-status') {
        // Only a direct loopback connection with no proxy forwarding headers (a reverse proxy would make every caller look local).
        const remote = req.socket?.remoteAddress ?? '';
        const direct = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote) && !req.headers['x-forwarded-for'] && !req.headers.forwarded && !req.headers['x-real-ip'];
        if (!outboxStatus || !direct) return respond(res, 404, { error: 'not_found' });
        return respond(res, 200, await outboxStatus());
      }
      // Generated temple records (src/temple-documents.ts): the registration acknowledgement and the Executive Officer appointment record, as PDF.
      // Readable by the temple's own people and by the Ministry scope that covers the temple (the registry read check); every download is audited.
      // Verification of a reference printed on a document: signed-in readers only; unknown and unauthorised answers are identical.
      if (req.method === 'GET' && path === '/v1/registry/documents/verify') {
        if (!registry) return respond(res, 503, { error: 'registry_unavailable' });
        return respond(res, 200, await registry.verifyDocument(session, new URL(req.url ?? '/', 'http://localhost').searchParams.get('ref')));
      }
      // Who holds, or once held, an ITMS code (the temple's stable internal ID never changes when the code is corrected).
      if (req.method === 'GET' && path === '/v1/registry/itms') {
        if (!registry) return respond(res, 503, { error: 'registry_unavailable' });
        return respond(res, 200, await registry.itmsLookup(session, new URL(req.url ?? '/', 'http://localhost').searchParams.get('code')));
      }
      if (req.method === 'GET' && path?.startsWith('/v1/registry/documents/')) {
        if (!registry) return respond(res, 503, { error: 'registry_unavailable' });
        const kind = path!.slice('/v1/registry/documents/'.length);
        if (kind !== 'acknowledgement' && kind !== 'eo-appointment') return respond(res, 404, { error: 'not_found' });
        const { temple, changes } = await registry.temple(session, new URL(req.url ?? '/', 'http://localhost').searchParams.get('temple') ?? '');
        const decided = (k: string) => changes.find(c => c.kind === k && c.status === 'approved');
        const change = decided(kind === 'acknowledgement' ? 'onboard' : 'officer');
        if (!change) return respond(res, 404, { error: kind === 'acknowledgement' ? 'registration_not_found' : 'appointment_not_found' });
        const dc = await access.soleOfficer(session, temple.stateScope, temple.jurisdiction).catch(() => null);
        const eoHolder = (await access.roleHolders(session, temple.id, ['executive-officer']).catch(() => ({} as Record<string, { name: string; personId?: string; login?: string }[]>)))['executive-officer']?.[0];
        const approverId = change.decision?.by ?? '';
        const people = { approver: dc && dc.personId === approverId ? dc.name : approverId || '—', eo: eoHolder?.name };
        const facts = kind === 'acknowledgement' ? acknowledgementFacts(temple, change, people, new Date()) : appointmentFacts(temple, change, people, new Date());
        await registry.documentIssued(session, temple.id, { kind, reference: facts.reference, changeId: change.id, title: facts.title, sections: facts.sections });
        const pdf = await renderDocument(facts, kind === 'acknowledgement' ? temple.names?.official_kn : temple.names?.official_kn);
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `attachment; filename="${encodeURIComponent(temple.id)}-${kind}.pdf"` });
        return res.end(pdf);
      }
      // A temple's own logo for the Ministry and the temple alike (the identity workflow stores it); the default mark when none was uploaded.
      if (req.method === 'GET' && path === '/v1/registry/logo') {
        if (!hospitality) return respond(res, 503, { error: 'unavailable' });
        const params = new URL(req.url ?? '/', 'http://localhost').searchParams, asked = Number(params.get('version'));
        const l = await hospitality.templeIdentity.logoOf(session, params.get('temple'), Number.isInteger(asked) && asked > 0 ? asked : undefined);
        res.writeHead(200, { 'Content-Type': l?.contentType ?? 'image/png', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
        return res.end(l?.body ?? await readFile(new URL('../assets/staff/art/mytemple-logo.png', import.meta.url)));
      }
      // Org chart (src/org-chart.ts): the temple's line from the District Commissioner down, built from who holds each role today. Any signed-in
      // assignment may read its own temple's chart; a Ministry assignment reads a temple of its own scope (?temple=, else its first temple).
      if (req.method === 'GET' && path === '/v1/org-chart') {
        const profile = await access.profile(session);
        const active = profile.active;
        if (!active) throw new AccessError(409, 'assignment_required');
        if (!registry) return respond(res, 503, { error: 'registry_unavailable' });
        let templeId = active.institution;
        let choices: { id: string; name: string }[] = [];
        if (active.workspace === 'ministry') {
          const { temples } = await registry.overview(session);
          choices = temples.map(t => ({ id: t.id, name: t.name }));
          const asked = new URL(req.url ?? '/', 'http://localhost').searchParams.get('temple');
          templeId = (asked && choices.some(t => t.id === asked) ? asked : choices[0]?.id) ?? '';
          if (!templeId) return respond(res, 200, { temples: [], chart: null });
        }
        const temple = await registry.settings(templeId);
        if (!temple) return respond(res, 404, { error: 'not_found' });
        const [ministry, local] = await Promise.all([
          temple.stateScope ? access.roleHolders(session, temple.stateScope, ['deputy-commissioner'], temple.jurisdiction).catch(() => ({})) : {},
          access.roleHolders(session, temple.id, orgChartRoles()).catch(() => ({})),
        ]);
        const strip = (h: Holders) => Object.fromEntries(Object.entries(h).map(([r, l]) => [r, l.map(p => ({ name: p.name, personId: p.personId, ...(p.you ? { you: true } : {}) }))]));
        const chart = buildOrgChart({ temple: { id: temple.id, name: temple.name }, ministry: strip(ministry), local: strip(local), activeRole: active.role, roleLabel });
        return respond(res, 200, { temples: choices, chart });
      }
      // Temple binding: a form or request sent from a page opened for one temple is refused when this session now works in another temple
      // (the person switched temple in another tab). The page sends the temple it was opened for in x-work-scope.
      if (req.method !== 'GET' && req.headers['x-work-scope'] !== undefined && path !== '/v1/assignment' && path !== '/v1/assignment/select' && !(path ?? '').startsWith('/v1/dev/')) {
        const current = (await access.profile(session)).active;
        if (!current || req.headers['x-work-scope'] !== workScope(session, current.id)) throw new AccessError(409, 'assignment_changed');
      }
      if (req.method === 'GET' && path === '/v1/session/timing') return respond(res, 200, await access.sessionTiming(session));
      if (req.method === 'GET' && path === '/v1/session') {
        // Temple assignments carry the registry display name for the assignment chooser (names only; scope is unchanged).
        const profile = await access.profile(session);
        if ((profile as { passwordChangeRequired?: boolean }).passwordChangeRequired) return respond(res, 403, { error: 'password_change_required' });
        if (req.headers['x-work-scope'] !== undefined && (!profile.active || req.headers['x-work-scope'] !== workScope(session,profile.active.id)))
          throw new AccessError(409,'assignment_changed');
        const names = new Map<string, string>();
        if (registry) for (const a of profile.assignments) if (a.workspace === 'temple' && !names.has(a.institution)) {
          const record = await registry.settings(a.institution).catch(() => null);
          if (record?.name) names.set(a.institution, record.name);
        }
        // MA-1 (Shashi 2026-12-18): an old supervisor-type seat is not offered when the same person holds its administrator role at the same
        // temple (the old seat still works until it is ended; the one in use, and under OM-1 every joined seat, stays listed so the jobs card matches its count). Every seat carries its plain role name.
        const holds = new Set(profile.assignments.map(a => a.institution + '|' + a.role));
        const shown = profile.assignments.filter(a => a.id === profile.active?.id || profile.seatIds.includes(a.id) || !(replacedByAdministrator[a.role] && holds.has(a.institution + '|' + replacedByAdministrator[a.role])));
        // The active counter's own name for the top bar, where its id is a generated one ("counter-5182ec0e").
        const counterName = profile.active?.station && deviceAdmin ? await deviceAdmin.ownCounterName(session).catch(() => null) : null;
        const stationName = counterName ? stationLabel(counterName) : null;
        return respond(res, 200, { ...profile, ...(stationName ? { stationName } : {}), assignments: shown.map(a => ({ ...a, label: roleLabel(a.role), ...(names.has(a.institution) ? { displayName: names.get(a.institution) } : {}) })) });
      }
      if (req.method !== 'POST') return respond(res, 404, { error: 'not_found' });
      // UPI gateway webhook for one temple's own merchant (server to server). Verified with that temple's webhook secret (src/upi-payments.ts).
      const upiHook = /^\/v1\/upi\/razorpay\/webhook\/(TR-[A-Z0-9-]+-\d{6})$/.exec(path ?? "");
      if (upiHook && upi?.enabled) {
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new AccessError(415, 'json_required');
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 65536) throw new AccessError(413, 'request_too_large'); chunks.push(chunk); }
        const result = await upi.webhook(upiHook[1], Buffer.concat(chunks).toString('utf8'), req.headers as Record<string, string | string[] | undefined>);
        return respond(res, result.status, result.body);
      }
      // Payment provider callback (server to server, no staff session or browser origin). Authenticated by an HMAC over the raw body.
      if (path === '/v1/payments/simulator/callback' && bookings?.simulatorEnabled) {
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new AccessError(415, 'json_required');
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 16384) throw new AccessError(413, 'request_too_large'); chunks.push(chunk); }
        const signature = req.headers['x-myprayer-signature'];
        const result = await bookings.callback(Buffer.concat(chunks).toString('utf8'), typeof signature === 'string' ? signature : undefined);
        return respond(res, result.status, result.body);
      }
      // Accommodation and prasada online payments: provider callback (server to server), HMAC over the raw body. Only the local test
      // provider exists (development); without a configured provider the route does not exist.
      if (path === '/v1/hospitality/payments/callback' && hospitality?.payments) {
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new AccessError(415, 'json_required');
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 16384) throw new AccessError(413, 'request_too_large'); chunks.push(chunk); }
        const signature = req.headers['x-myprayer-signature'];
        const result = await hospitality.payments.callback(Buffer.concat(chunks).toString('utf8'), typeof signature === 'string' ? signature : undefined);
        return respond(res, result.status, result.body);
      }
      // Sanitation sensors (server to server, no staff session or browser origin): a registered synthetic device posts a sequenced reading with its own key.
      if (path === '/v1/sanitation/sensors/readings' && hospitality) {
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new AccessError(415, 'json_required');
        const body = await json(req, 2048);
        const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_.-]{40,120})$/)?.[1];
        const result = await hospitality.sanitationSensors.ingest(token, body);
        return respond(res, result.replayed ? 200 : 201, result);
      }
      // Pre-GCP batch 9 (M13-01, FV-4): festival gate-counter feeds (server to server, no staff session or browser origin; the feed key authenticates).
      if (path === '/v1/festival/feed/readings' && hospitality) {
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new AccessError(415, 'json_required');
        const body = await json(req, 65536);
        const result = await hospitality.festivalExtensions.ingest(req.headers.authorization?.match(/^Bearer (fvf_[A-Za-z0-9_-]{32})$/)?.[1] ?? null, body);
        return respond(res, result.status, result.body);
      }
      // Print agents (server to server, no staff session or browser origin). Enrollment by one-time code; then a bearer token.
      if (path?.startsWith('/v1/print-agent/') && printAgents) {
        if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new AccessError(415, 'json_required');
        const body = await json(req);
        const auth = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{40,64})$/)?.[1];
        if (path === '/v1/print-agent/enroll') return respond(res, 201, await printAgents.enroll(body));
        if (path === '/v1/print-agent/lease') return respond(res, 200, await printAgents.lease(auth));
        if (path === '/v1/print-agent/dispatching') return respond(res, 200, await printAgents.dispatching(auth, body));
        if (path === '/v1/print-agent/report') return respond(res, 200, await printAgents.report(auth, body));
        return respond(res, 404, { error: 'not_found' });
      }
      // The check is unchanged; the refusal names the address the portal is served from (public anyway) so a page opened at another
      // address (127.0.0.1 instead of localhost, another port) can tell the person where to go instead of failing silently.
      if (req.headers.origin !== portalOrigin) return respond(res, 403, { error: 'origin_denied', expectedOrigin: portalOrigin });

      // Devotee complaint and private status check (module 10): anonymous, same portal origin, JSON only; the service evidences both.
      // Devotee SMS unsubscribe (SH-03): anonymous; the token is the authority (keyed MAC); idempotent; evidenced by the service.
      if (req.method === 'POST' && hospitality && path === '/v1/public/notices/unsubscribe') {
        const body = await json(req, 1024);
        const r = await hospitality.notices.unsubscribe(body.token);
        return respond(res, r.withdrawn ? 200 : r.reason === 'invalid_link' ? 404 : 409, r);
      }
      // Pre-GCP batch 5 public devotee support (M10): OTP status, attachments, appeals, feedback; abuse controls see a keyed hash of the address.
      if (req.method === 'POST' && hospitality && supportPublicPath(path ?? '')) {
        const r = await supportPublicPost(hospitality, path!, await json(req, 900_000), { address: req.socket?.remoteAddress ?? '' });
        return respond(res, r.status, r.body);
      }
      // Phase 10: public cleanliness report and its private status check (anonymous, same portal origin, JSON only; photos up to ~350 KB of base64).
      if (req.method === 'POST' && hospitality && /^\/v1\/public\/temples\/[^/]+\/cleanliness\/(report|status)$/.test(path ?? '')) {
        const code = decodeURIComponent(path!.split('/')[4]), address = req.socket?.remoteAddress ?? '';
        const body = await json(req, 400_000);
        if (path!.endsWith('/status')) return respond(res, 200, await hospitality.sanitationReports.status(code, body, { address }));
        const result = await hospitality.sanitationReports.submit(code, body, { address });
        return respond(res, result.replayed ? 200 : 201, result);
      }
      if (req.method === 'POST' && hospitality && /^\/v1\/public\/temples\/[^/]+\/grievances(\/status)?$/.test(path ?? '')) {
        const code = decodeURIComponent(path!.split('/')[4]);
        const body = await json(req, 8192);
        if (path!.endsWith('/status')) return respond(res, 200, await hospitality.grievances.statusCheck(code, body));
        // M10-02 abuse controls (GR-15): per-source hourly limit, duplicate window and blocked sources, before the case is created.
        await hospitality.support.guardPublicIntake(code, body, { address: req.socket?.remoteAddress ?? '' });
        const result = await hospitality.grievances.submitPublic(code, body);
        return respond(res, result.replayed ? 200 : 201, result);
      }
      // Pre-GCP batch 6: public devotee actions (anonymous, same portal origin, JSON only; each service evidences under public:online).
      if (req.method === 'POST' && hospitality && path?.startsWith('/v1/public/temples/')) {
        const r = await devoteePublicPost(hospitality, path, await json(req, 8192));
        if (r) return respond(res, r.status, r.body);
      }
      if (path !== '/v1/sign-out') access.assertAvailable();
      // UPI at the counters (src/upi-collect.ts): with the temple's UPI set-up active, a UPI payment must be one the gateway confirmed.
      if (upiCollect && req.method === 'POST' && path && Object.hasOwn(collectPaths, path)) {
        const actor = await access.activeActor(session).catch(() => null);
        const institution = actor?.assignment?.institution;
        if (actor && institution) {
          try {
            const claimed = await upiCollect.guard({ personId: actor.personId, institution, jurisdiction: actor.assignment?.jurisdiction, synthetic: actor.synthetic }, path, await json(req));
            if (claimed) upiClaims.set(res, claimed.release);
          } catch (error) { if (error instanceof UpiCollectRefusal) throw new AccessError(error.status, error.message); throw error; }
        }
      }
      // Not configured here (no UPI collection service): the donation form asks first, so answer plainly instead of a 404 in the browser console.
      if (!upiCollect && path === '/v1/upi/collect/ready' && req.method === 'POST') return respond(res, 200, { available: false, forms: [] });
      if (upiCollect && path?.startsWith('/v1/upi/collect')) {
        const actor = await access.activeActor(session);
        const institution = actor.assignment?.institution;
        if (!institution) throw new AccessError(403, 'permission_denied');
        const who = { personId: actor.personId, institution, jurisdiction: actor.assignment?.jurisdiction, synthetic: actor.synthetic };
        try {
          if (path === '/v1/upi/collect/ready') return respond(res, 200, await upiCollect.ready(who));
          if (req.method === 'POST' && path === '/v1/upi/collect') return respond(res, 201, { collection: await upiCollect.start(who, await json(req)) });
          if (req.method === 'POST' && path === '/v1/upi/collect/check') return respond(res, 200, { collection: await upiCollect.check(who, await json(req)) });
          if (req.method === 'POST' && path === '/v1/upi/collect/simulate') return respond(res, 200, { collection: await upiCollect.simulate(who, await json(req)) });
        } catch (error) { if (error instanceof UpiCollectRefusal) throw new AccessError(error.status, error.message); throw error; }
        return respond(res, 404, { error: 'not_found' });
      }
      // Local development only: script the SMS and payout simulators and deliver a provider receipt. Absent from production.
      if (hospitality?.sanitationSimulators && path === '/v1/dev/sanitation-simulator') {
        const body = await json(req);
        const sim = hospitality.sanitationSimulators;
        const steps = (v: unknown, allowed: string[]) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && allowed.includes(x)) : [];
        if (body.action === 'sms.script') { sim.sms.script(...steps(body.steps, ['transient', 'permanent', 'lose_response']) as ('transient' | 'permanent' | 'lose_response')[]); return respond(res, 200, { ok: true }); }
        if (body.action === 'payout.script') { sim.payout.script(...steps(body.steps, ['transient', 'permanent', 'lose_response']) as ('transient' | 'permanent' | 'lose_response')[]); return respond(res, 200, { ok: true }); }
        if (body.action === 'sms.receipt' && typeof body.providerRef === 'string' && (body.status === 'delivered' || body.status === 'undelivered' || body.status === 'expired')) {
          sim.sms.receipt(body.providerRef, body.status, typeof body.code === 'string' ? body.code : undefined);
          return respond(res, 200, await hospitality.rituals.receipt(body.providerRef, body.status, typeof body.code === 'string' ? body.code : undefined));
        }
        if (body.action === 'sweep') return respond(res, 200, await hospitality.sweep());
        throw new AccessError(400, 'invalid_simulator_action');
      }
      // Pre-GCP batch 7 raw uploads (src/extra-http.ts): the body is read up to the image limit plus one byte, never parsed as JSON.
      if (req.method === 'POST' && hospitality && path && Object.hasOwn(extraUploads, path)) {
        const declared = req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
        const chunks: Buffer[] = [];
        let length = 0;
        const cap = 5 * 1024 * 1024 + 1;
        // Read past the limit (without keeping it) so the 413 reaches a client that is still sending; stop reading for good at 32 MB.
        let seen = 0;
        for await (const chunk of req as AsyncIterable<Buffer>) {
          seen += chunk.length;
          if (seen > 32 * 1024 * 1024) break;
          const room = cap - length;
          if (room <= 0) continue;
          chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
          length += Math.min(chunk.length, room);
        }
        const reply = await extraUploads[path](hospitality, session, new URL(req.url ?? '', 'http://local').searchParams, declared, Buffer.concat(chunks));
        return respond(res, reply.status, reply.body);
      }
      if (hospitality && path && Object.hasOwn(hospitalityRoutes, path)) {
        // Phase 6 round 3: a food, kitchen, stay or payment request that names another temple than the one the session works in is refused, never silently done at the working temple.
        const hospitalityBody = await json(req); if (/^\/v1\/(prasada|kitchen|food|hospitality|accommodation|procurement|stores|rituals|deity-visits|sanitation)\//.test(path) || path.startsWith("/v1/tenders/vendors")) await refuseForeignTemple(access, session, hospitalityBody);
        const reply = await hospitalityRoutes[path](hospitality, session, hospitalityBody);
        // Governance records open in the workspace of whoever acted: the temple's board or the Ministry's case work.
        if (typeof reply.body.drawerUrl === 'string' && reply.body.drawerUrl.startsWith('@governance/')) {
          const [kind, id] = reply.body.drawerUrl.slice('@governance/'.length).split('/');
          const ministry = assignmentWorkspace((await access.activeActor(session)).assignment?.role ?? '') === 'ministry';
          reply.body.drawerUrl = ministry ? (kind === 'cases' || kind === 'orders' ? `/ministry/governance/${kind}/${id}` : '/ministry/governance')
            : (kind === 'notifications' || kind === 'inspections' ? '/temple/governance' : `/temple/governance/${kind}/${id}`);
        }
        // Oversight records open in the workspace of whoever acted: the temple's board or the Ministry's dashboard.
        if (typeof reply.body.drawerUrl === 'string' && reply.body.drawerUrl.startsWith('@oversight/')) {
          const [kind, id] = reply.body.drawerUrl.slice('@oversight/'.length).split('/');
          const ministry = assignmentWorkspace((await access.activeActor(session)).assignment?.role ?? '') === 'ministry';
          const root = ministry ? '/ministry/oversight' : '/temple/oversight';
          reply.body.drawerUrl = !kind ? root : kind === 'notifications' ? (ministry ? root : root + '/inbox') : `${root}/${kind}/${id}`;
        }
        return respond(res, reply.status, reply.body);
      }
      switch (path) {
        case '/v1/password/change': {
          if (!credentials) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const result = await access.changePassword(session, account => credentials.change(account.id, account.staffLogin ?? '', account.displayName, field(body.current, 256), field(body.next, 256)));
          return respond(res, 200, { ...result, signInAgain: true }, [cookie(staffCookie)]);
        }
        case '/v1/recovery/codes': {
          // The signed-in District Commissioner makes a fresh set of recovery codes (the old set stops working). Shown once.
          if (!credentials) throw new AccessError(404, 'not_found');
          await fresh(session, await json(req));
          const issued = await access.issueRecoveryCodes(session, account => credentials.issueRecoveryCodes(account.id));
          return respond(res, 200, issued);
        }
        case '/v1/recovery/use': {
          // Not signed in: login + one recovery code + a new password. Counts as a sign-in attempt for lockout; every outcome is audited.
          if (!credentials) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const login = field(body.login, 160);
          let outcome;
          try { outcome = await credentials.recoverWithCode(login, field(body.code, 40), field(body.next, 256)); }
          catch (error) { await access.recordRecovery(login, 'denied', error instanceof AccessError ? error.message : 'failed'); throw error; }
          if ('refusal' in outcome) return respond(res, 400, { error: outcome.refusal, field: 'next' });
          await access.recordRecovery(login, 'allowed', 'recovery_code', outcome.accountId);
          return respond(res, 200, { recovered: true, signInAgain: true });
        }
        case '/v1/staff/suspend': {
          const body = await json(req);
          await fresh(session, body);
          return respond(res, 200, { ...await access.suspend(session, field(body.account, 160), field(body.reason, 200), body.requestRemoval === true || body.requestRemoval === 'yes'), drawerUrl: usersUrl + '/' + encodeURIComponent(field(body.account, 160)) });
        }
        case '/v1/staff/seat-suspend':
        case '/v1/staff/seat-reinstate': {
          const body = await json(req);
          await fresh(session, body);
          const resume = path.endsWith('reinstate');
          return respond(res, 200, { ...await access.suspendSeat(session, field(body.account, 160), field(body.assignment, 160), field(body.reason, 200), resume), drawerUrl: usersUrl + '/' + encodeURIComponent(field(body.account, 160)) });
        }
        // Transfers between temples (src/access.ts): the origin's Executive Officer offers (the release), the destination's accepts or rejects. One reference.
        case '/v1/transfers/offer': {
          const body = await json(req);
          await fresh(session, body);
          const code = field(body.toTemple, 60).trim();
          const toTemple = registry && /^[A-Za-z0-9-]{2,40}$/.test(code) ? await registry.byCode(code) : null;
          if (!toTemple) throw Object.assign(new AccessError(400, 'unknown_temple'), { field: 'toTemple' });
          const view = await access.rosterView(session);
          const here = registry ? await registry.temple(session, view.institution).catch(() => null) : null;
          const t = await access.transferOffer(session, { accountId: field(body.account, 160), toInstitution: toTemple.id, toName: toTemple.name, fromName: here?.temple.name, roles: rolesOf(body), effectiveDate: field(body.effectiveDate, 10), reason: field(body.reason, 200) });
          return respond(res, 201, { transfer: t.id, drawerUrl: '/temple/transfers' });
        }
        case '/v1/transfers/withdraw': {
          const body = await json(req);
          await fresh(session, body);
          await access.transferWithdraw(session, field(body.transfer, 40));
          return respond(res, 200, { drawerUrl: '/temple/transfers' });
        }
        case '/v1/transfers/decide': {
          const body = await json(req);
          await fresh(session, body);
          const id = field(body.transfer, 40), accept = body.decision === 'accept';
          const t = await access.transferDecide(session, id, accept, typeof body.note === 'string' ? body.note : '');
          if (!accept) return respond(res, 200, { transfer: t.id, drawerUrl: '/temple/transfers' });
          const roster = await access.rosterView(session);
          const until = new Date(Date.now() + 365 * 86400000), granted: string[] = [];
          try {
            for (const role of t.roles) {
              const r = await access.roster.propose(session, { ...(await userRoleProposal(session, role, {}, 'transfer-' + t.id + '-' + role, until, roster.self)), subjectAccountId: t.accountId }) as { state?: string; assignmentId?: string };
              if (r.state !== 'approved' || !r.assignmentId) throw new AccessError(409, 'transfer_grant_failed');
              granted.push(r.assignmentId);
            }
          } catch (error) {
            for (const seat of granted) await access.revokeAssignment(session, t.accountId, seat, 'role_change').catch(() => undefined);
            await access.transferRevert(session, id);
            throw error;
          }
          await access.transferFinish(session, id, granted);
          return respond(res, 200, { transfer: id, granted: granted.length, drawerUrl: '/temple/transfers' });
        }
        case '/v1/users/bring': {
          // A person who already works at another temple: ask for a role for them here. The EO of this temple decides, like any role request.
          const body = await json(req);
          const found = await access.findPersonToBring(session, field(body.login, 60));
          const roles = rolesOf(body), validUntil = untilOf(body), key = field(body.key, 60);
          if (!roles.length) throw new AccessError(400, 'invalid_request');
          const roster = await access.rosterView(session);
          const results = [];
          for (const role of roles) results.push(await access.roster.propose(session, { ...(await userRoleProposal(session, role, body, key + '-' + role, validUntil, roster.self)), subjectAccountId: found.accountId }));
          return respond(res, 201, { added: results, name: found.name, drawerUrl: usersUrl });
        }
        case '/v1/staff/reinstate': {
          const body = await json(req);
          await fresh(session, body);
          return respond(res, 200, { ...await access.reinstate(session, field(body.account, 160), field(body.reason, 200)), drawerUrl: usersUrl + '/' + encodeURIComponent(field(body.account, 160)) });
        }
        case '/v1/staff/password-reset': {
          if (!credentials) throw new AccessError(404, 'not_found');
          const body = await json(req);
          await fresh(session, body);
          const password = typeof body.password === 'string' ? body.password : '';
          const result = await access.resetPassword(session, field(body.account, 160), field(body.reason, 200), async target => credentials.setTemporary(target.id, target.staffLogin ?? '', target.displayName, password));
          return respond(res, 200, { ...result, drawerUrl: usersUrl + '/' + encodeURIComponent(field(body.account, 160)) });
        }
        case '/v1/session/end-all': {
          return respond(res, 200, await access.signOutEverywhere(session), [cookie(staffCookie)]);
        }
        case '/v1/otp/request': {
          if (!credentials) throw new AccessError(404, 'not_found');
          access.assertAvailable();
          const body = await json(req);
          return respond(res, 200, await credentials.requestOtp({
            login: body.login === undefined ? undefined : field(body.login, 160), phone: body.phone === undefined ? undefined : field(body.phone, 40),
          }));
        }
        case '/v1/otp/verify':
        case '/v1/password': {
          if (!credentials) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const outcome = await access.startVerified(() => path === '/v1/password'
            ? credentials.password(field(body.login, 160), field(body.password, 256))
            : credentials.verifyOtp(field(body.id, 40), field(body.code, 6)));
          await access.logout(session, attempt);
          return respond(res, 200, { captureUrl: outcome.captureUrl }, [cookie(staffCookie), cookie(attemptCookie, outcome.attempt, attemptSeconds)]);
        }
        case '/v1/dev/sign-in': {
          if (!credentials || !access.devShortcut()) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const login = field(body.login, 160);
          const fixture = login === 'tester' || /^syn-[a-z0-9-]+$/.test(login);
          const supplied = typeof body.password === 'string' && body.password.length > 0;
          const password = !supplied && fixture ? await lotusFixturePassword() : field(body.password, 256);
          if (!password) throw new AccessError(401, 'password_required');
          const outcome = await access.devSession(() => credentials.password(login, password));
          await access.logout(session, attempt);
          return respond(res, 200, { needsAssignment: outcome.needsAssignment }, [cookie(attemptCookie), cookie(staffCookie, outcome.session, sessionSeconds)]);
        }
        case '/v1/step-up/start': {
          const body = await json(req);
          const outcome = await access.stepUpStart(session, field(body.purpose, 60));
          if (outcome.satisfied) return respond(res, 200, { satisfied: true });
          return respond(res, 200, { captureUrl: outcome.captureUrl }, [cookie(attemptCookie, outcome.attempt, attemptSeconds)]);
        }
        case '/v1/step-up/complete': {
          if (!attempt) throw new AccessError(401, 'photo_challenge_required');
          const body = await json(req, 450000);
          let frames: string[] | undefined;
          if (body.frames !== undefined) {
            if (!Array.isArray(body.frames) || body.frames.length !== 2) throw new AccessError(400, 'invalid_capture');
            frames = body.frames.map(value => field(value, 210000));
          }
          const outcome = await access.stepUpComplete(session, attempt, field(body.purpose, 60), frames);
          return respond(res, 200, outcome, [cookie(attemptCookie)]);
        }
        case '/v1/sign-in': {
          const body = await json(req);
          const outcome = await access.start(field(body.proof, 12000));
          await access.logout(session, attempt);
          return respond(res, 200, { captureUrl: outcome.captureUrl }, [cookie(staffCookie), cookie(attemptCookie, outcome.attempt, attemptSeconds)]);
        }
        case '/v1/photo/complete': {
          if (!attempt) throw new AccessError(401, 'photo_challenge_required');
          let frames: string[] | undefined;
          if (req.headers['content-type']?.split(';')[0] === 'application/json') {
            const body = await json(req, 450000);
            if (body.frames !== undefined) {
              if (!Array.isArray(body.frames) || body.frames.length !== 2) throw new AccessError(400, 'invalid_capture');
              frames = body.frames.map(value => field(value, 210000));
            }
          }
          const outcome = await access.complete(attempt, frames);
          return respond(res, 200, { needsAssignment: outcome.needsAssignment }, [cookie(attemptCookie), cookie(staffCookie, outcome.session, sessionSeconds)]);
        }
        case '/v1/assignment-task': {
          const body = await json(req);
          const { tasks } = await assignmentTasks(session, req.headers['x-work-scope']);
          const task = tasks.find(t => t.assignment === body.assignment && t.href === body.href && t.task === body.task);
          if (!task) throw new AccessError(403, 'assignment_denied');
          const next = await access.select(session, task.assignment);
          return respond(res, 200, { destination: task.href }, [cookie(staffCookie, next, sessionSeconds)]);
        }
        case '/v1/assignment': {
          const body = await json(req);
          if (req.headers['x-work-scope'] !== undefined) {
            const { active } = await access.profile(session);
            if (!active || req.headers['x-work-scope'] !== workScope(session,active.id)) throw new AccessError(409,'assignment_changed');
          }
          const next = await access.select(session, field(body.assignment, 120));
          const profile = await access.profile(next);
          // `next`: a page of the new seat's workspace to open after the switch (e.g. Rooms and prices); anything else opens the workspace home.
          const home = '/' + (profile.active?.workspace ?? 'temple');
          const back = typeof body.next === 'string' && body.next.length < 200 && /^\/(temple|ministry)(\/[A-Za-z0-9/_-]*)?$/.test(body.next) && body.next.startsWith(home) ? body.next : home + '?switched=1';
          return respond(res, 200, { ...profile, drawerUrl: back }, [cookie(staffCookie, next, sessionSeconds)]);
        }
        // Identity & Access lifecycle (server-side scope and approval rules apply; each action is evidenced).
        case '/v1/lifecycle/end-sessions': {
          const body = await json(req);
          await access.endSessions(session, field(body.account, 160), { reason: field(body.reason, 40) as never, institution: field(body.institution, 120), station: body.station === undefined ? undefined : field(body.station, 120) });
          return respond(res, 200, { ended: true });
        }
        case '/v1/lifecycle/delegate': {
          const body = await json(req);
          await fresh(session, body);
          if (!Array.isArray(body.permissions) || body.permissions.length > 20) throw new AccessError(400, 'invalid_request');
          const result = await access.delegate(session, { toAccountId: field(body.account, 160), permissions: body.permissions.map(item => field(item, 120)), validUntil: new Date(field(body.validUntil, 40)), instrument: field(body.instrument, 200), reason: typeof body.reason === 'string' ? field(body.reason, 200) : '' });
          return respond(res, 200, result);
        }
        // Module approver (src/module-approvers.ts): the EO names an administrator to approve one module, with the EO's handed-over powers.
        case '/v1/lifecycle/module-approver': {
          const body = await json(req);
          await fresh(session, body);
          const view = await access.rosterView(session);
          const result = await access.delegate(session, { toAccountId: field(body.account, 160), permissions: (view as { handover?: string[] }).handover ?? [],
            validUntil: new Date(field(body.validUntil, 40) + 'T23:59:59+05:30'), instrument: field(body.instrument, 200), modules: [field(body.module, 40)], reason: typeof body.reason === 'string' ? field(body.reason, 200) : '' });
          return respond(res, 200, result);
        }
        case '/v1/lifecycle/revoke-delegation': {
          const body = await json(req);
          await access.revokeDelegation(session, field(body.account, 160), field(body.assignment, 160));
          return respond(res, 200, { revoked: true });
        }
        case '/v1/policies/propose':
        case '/v1/policies/decide': {
          if (!policies) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/policies/propose') {
            const proposed = await policies.propose(session, body);
            return respond(res, 'replayed' in proposed ? 200 : 201, { policy: proposed, drawerUrl: policiesUrl });
          }
          return respond(res, 200, { policy: await policies.decide(session, body), drawerUrl: policiesUrl });
        }
        case '/v1/workflow/verify': {
          if (!hospitality) throw new AccessError(404,'not_found');
          const body=await json(req);
          const service=checksByService.find(s=>s && s.kind===body.kind);
          if (service) return respond(res,200,await service.verify(session,body));
          return respond(res,200,body.kind==='tariffs' && ticketing ? await ticketing.verifyTariff(session,body) : await hospitality.verification.verify(session,body));
        }
        case '/v1/staff/submit':
        case '/v1/roster/propose': {
          const body = await json(req);
          const contract = body.contract && typeof body.contract === 'object' && !Array.isArray(body.contract) ? body.contract as Record<string, unknown> : undefined;
          if (!Array.isArray(body.permissions) || body.permissions.length > (body.role==='workflow-verifier'?100:40) || (contract && (!Array.isArray(contract.duties) || contract.duties.length > 10))) throw new AccessError(400, 'invalid_request');
          const initial = { key: field(body.key, 80), ministryReview: body.ministryReview==='yes'||body.ministryReview===true, role: field(body.role, 80), permissions: body.permissions.map(item => field(item, 120)),
            validUntil: new Date(field(body.validUntil, 40)), ...(body.station === undefined || body.station === '' ? {} : { station: field(body.station, 120) }), ...(body.renews === undefined ? {} : { renews: field(body.renews, 160) }),
            ...(body.workReference === undefined || body.workReference === '' ? {} : { workReference: field(body.workReference, 80) }),
            ...(contract ? { contract: { rosterRef: field(contract.rosterRef, 80), duties: (contract.duties as unknown[]).map(d => field(d, 80)), endsOn: new Date(field(contract.endsOn, 40)) } } : {}) };
          if (initial.role==='cashier' && (!initial.station || (deviceAdmin && !(await deviceAdmin.staffCounters(session)).some(c=>c.id===initial.station)))) throw new AccessError(400,'counter_required');
          if (path==='/v1/roster/propose') return respond(res,200,await access.roster.propose(session,{...initial,subjectAccountId:field(body.account,160)}));
          if (body.temple || contract || !credentials?.canRegister()) throw new AccessError(400,'invalid_request');
          const password=field(body.password,256);
          if(password.length<15) throw new AccessError(400,'invalid_temporary_password');
          const worker=body.contractor as Record<string,unknown>|undefined;
          { const refusal = checkPassword(password, { login: field(body.login, 60), name: field(body.name, 80) }); if (refusal) return respond(res, 400, { error: refusal, field: 'password' }); }
          const added=await access.addStaffMember(session,{name:field(body.name,80),login:field(body.login,60),
            ...(body.enrollment ? {enrollment:field(body.enrollment,120)} : {}),
            ...(body.kind==='contractor'?{contractor:{firm:field(worker?.firm,80),duties:Array.isArray(worker?.duties)?worker.duties.map(d=>field(d,80)):[]}}:{})},
            (accountId,login)=>credentials.register(accountId,login,password,field(body.name,80)),initial);
          return respond(res,201,{...added,drawerUrl:'/temple/staff#roster-requests'});
        }
        case '/v1/staff/accounts': {
          // Add a staff member (temple) or a new person to nominate as a temple's first executive officer (Ministry, with temple).
          const body = await json(req);
          if (!credentials?.canRegister()) throw new AccessError(503, 'lifecycle_unavailable');
          const password = typeof body.password === 'string' ? body.password : '';
          if (password.length < 15 || password.length > 256) return respond(res, 400, { error: 'invalid_temporary_password', field: 'password' });
          const contractorBody = body.contractor && typeof body.contractor === 'object' && !Array.isArray(body.contractor) ? body.contractor as Record<string, unknown> : undefined;
          const kind = body.kind === 'contractor' ? 'contractor' : 'staff';
          const temple = body.temple === undefined || body.temple === '' ? undefined : field(body.temple, 120);
          if (temple) {
            if (!registry) throw new AccessError(404, 'not_found');
            await registry.inScopeForProposal(session, temple, body.replace === true || body.replace === '1');
          }
          const duties = contractorBody && Array.isArray(contractorBody.duties) ? contractorBody.duties.slice(0, 5).map(d => field(d, 80)) : [];
          const enrollment = typeof body.enrollment === 'string' && body.enrollment.trim() ? field(body.enrollment, 120) : undefined;
          const mobile = typeof body.mobile === 'string' && body.mobile.trim() ? field(body.mobile, 16) : undefined;
          const email = typeof body.email === 'string' && body.email.trim() ? field(body.email, 120) : undefined;
          { const refusal = checkPassword(password, { login: field(body.login, 60), name: field(body.name, 80) }); if (refusal) return respond(res, 400, { error: refusal, field: 'password' }); }
          const added = await access.addStaffMember(session, { name: field(body.name, 80), login: field(body.login, 60), ...(enrollment ? { enrollment } : {}), ...(mobile ? { mobile } : {}), ...(email ? { email } : {}),
            ...(kind === 'contractor' ? { contractor: { firm: contractorBody ? field(contractorBody.firm, 80) : '', duties } } : {}), ...(temple ? { temple } : {}) },
            (accountId, login) => credentials.register(accountId, login, password, field(body.name, 80)));
          return respond(res, 201, { ...added, ...(temple ? { drawerUrl: '/ministry/registry/temples/' + encodeURIComponent(temple) } : { drawerUrl: '/temple/staff#added-people' }) });
        }
        case '/v1/staff/enrollment': {
          const body = await json(req);
          return respond(res, 200, { ...await access.recordEnrollment(session, field(body.account, 60), field(body.enrollment, 120)), drawerUrl: '/temple/staff#added-people' });
        }
        case '/v1/roster/confirm': return respond(res, 200, await access.roster.confirm(session, field((await json(req)).request, 160)));
        case '/v1/roster/approve': { const body = await json(req); return respond(res, 200, await access.roster.approve(session, field(body.request, 160), body)); }
        case '/v1/roster/return': {
          const body=await json(req);
          return respond(res,200,await access.roster.reject(session,field(body.request,160),field(body.correction,300)));
        }
        case '/v1/roster/reject': return respond(res, 200, await access.roster.reject(session, field((await json(req)).request, 160)));
        case '/v1/roster/reroute': return respond(res, 200, await access.roster.reroute(session, field((await json(req)).request, 160)));
        case '/v1/roster/withdraw': { const body = await json(req); return respond(res, 200, await access.roster.withdraw(session, field(body.account, 160), field(body.assignment, 160))); }
        // Users & Roles (UR-1..3). Change roles: tick = ask for the role (the EO approves; the EO's own changes work at once), untick = the
        // role ends now. Add a person: the account and their roles in one send. Remove a person: every role ends and they are signed out.
        case '/v1/users/roles': {
          const body = await json(req);
          const accountId = field(body.account, 160), key = field(body.key, 60);
          const wanted = rolesOf(body), validUntil = untilOf(body);
          const [users, roster] = await Promise.all([access.usersAndRoles(session), access.rosterView(session)]);
          const user = users.find(u => u.accountId === accountId);
          if (!user) throw new AccessError(404, 'assignment_not_found');
          const active = user.roles.filter(r => r.status === 'Active' && !r.delegatedBy);
          const pending = new Set(roster.requests.filter(r => r.subjectAccountId === accountId && ['proposed', 'confirmed', 'exception', 'ministry'].includes(r.state)).map(r => r.role));
          const add = wanted.filter(r => !active.some(x => x.role === r) && !pending.has(r) && !user.roles.some(x => x.role === r && x.status === 'Paused'));
          const remove = active.filter(r => !wanted.includes(r.role));
          if (!add.length && !remove.length) throw new AccessError(400, 'no_change');
          const proposals = [];
          for (const role of add) proposals.push(await userRoleProposal(session, role, body, key + '-' + role, validUntil, roster.self));
          for (const r of remove) await access.revokeAssignment(session, accountId, r.assignmentId, 'role_change');
          const results = [];
          for (const p of proposals) results.push(await access.roster.propose(session, { ...p, subjectAccountId: accountId }));
          return respond(res, 200, { added: results, removed: remove.length, drawerUrl: usersUrl + '/' + encodeURIComponent(accountId) });
        }
        case '/v1/users/add': {
          const body = await json(req);
          if (!credentials?.canRegister()) throw new AccessError(503, 'lifecycle_unavailable');
          const password = typeof body.password === 'string' ? body.password : '';
          if (password.length < 15 || password.length > 256) return respond(res, 400, { error: 'invalid_temporary_password', field: 'password' });
          const roles = rolesOf(body), validUntil = untilOf(body), key = field(body.key, 60);
          const roster = await access.rosterView(session);
          const worker = body.kind === 'contractor' ? (body.contractor && typeof body.contractor === 'object' && !Array.isArray(body.contractor) ? body.contractor as Record<string, unknown> : {}) : undefined;
          const proposals = [];
          for (const role of roles) {
            const p = await userRoleProposal(session, role, body, key + '-' + role, validUntil, roster.self);
            if (worker && p.permissions.some(isPrivilegedPermission)) return respond(res, 400, { error: 'contractor_privileged_grant' });
            proposals.push(p);
          }
          const mobile = typeof body.mobile === 'string' && body.mobile.trim() ? field(body.mobile, 16) : undefined;
          const person = { name: field(body.name, 80), login: field(body.login, 60), ...(mobile ? { mobile } : {}),
            ...(worker ? { contractor: { firm: field(worker.firm, 80), duties: Array.isArray(worker.duties) ? worker.duties.slice(0, 5).map(d => field(d, 80)) : [] } } : {}) };
          const [first, ...rest] = proposals;
          { const refusal = checkPassword(password, { login: person.login, name: person.name }); if (refusal) return respond(res, 400, { error: refusal, field: 'password' }); }
          const added = await access.addStaffMember(session, person, (accountId, login) => credentials.register(accountId, login, password, person.name), first);
          const results = [];
          for (const p of rest) results.push(await access.roster.propose(session, { ...p, subjectAccountId: added.accountId }));
          return respond(res, 201, { ...added, added: results, drawerUrl: usersUrl + '/' + encodeURIComponent(added.accountId) });
        }
        case '/v1/users/photo': {
          // PH-1: a staff photo as the raw JPEG body (the page shrinks it first), read up to 2 MB plus one byte; account and reason in the query.
          const chunks: Buffer[] = [];
          let length = 0;
          const cap = 2 * 1024 * 1024 + 1;
          for await (const chunk of req as AsyncIterable<Buffer>) {
            const room = cap - length;
            if (room <= 0) break;
            chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
            length += Math.min(chunk.length, room);
          }
          if ((req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '') !== 'image/jpeg') throw new AccessError(415, 'jpeg_required');
          const params = new URL(req.url ?? '', 'http://local').searchParams;
          const accountId = field(params.get('account') ?? '', 160);
          const result = await access.uploadStaffPhoto(session, accountId, Buffer.concat(chunks), (params.get('reason') ?? '').slice(0, 250));
          return respond(res, 201, { ...result, drawerUrl: usersUrl + '/' + encodeURIComponent(accountId) });
        }
        case '/v1/users/remove': {
          const body = await json(req);
          await fresh(session, body);
          const accountId = field(body.account, 160);
          const user = (await access.usersAndRoles(session)).find(u => u.accountId === accountId);
          if (!user || user.self) throw new AccessError(403, 'assignment_not_found');
          const active = user.roles.filter(r => r.status === 'Active' && !r.delegatedBy);
          if (!active.length) throw new AccessError(400, 'no_change');
          for (const r of active) await access.revokeAssignment(session, accountId, r.assignmentId, 'offboarding');
          return respond(res, 200, { removed: active.length, drawerUrl: usersUrl });
        }
        case '/v1/lifecycle/revoke-assignment': {
          const body = await json(req);
          await access.revokeAssignment(session, field(body.account, 160), field(body.assignment, 160), field(body.reason, 40) as 'offboarding');
          return respond(res, 200, { revoked: true });
        }
        case '/v1/ticketing/items/setting':
        case '/v1/ticketing/items/setting/decide': {
          if (!ticketing) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const result = await (path.endsWith('/decide') ? ticketing.decideSetting(session, body) : ticketing.changeSetting(session, body));
          return respond(res, 200, { setting: result, drawerUrl: itemUrl(result.id) });
        }
        case '/v1/ticketing/items/sankalpa':
        case '/v1/ticketing/items/sankalpa/decide': {
          if (!ticketing) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const result = await (path.endsWith('/decide') ? ticketing.decideSankalpa(session, body) : ticketing.proposeSankalpa(session, body));
          return respond(res, 200, { sankalpa: result, drawerUrl: itemUrl(result.id) });
        }
        case '/v1/ticketing/items/online':
        case '/v1/ticketing/items/online/decide':
        case '/v1/ticketing/items/online/suspend': {
          if (!ticketing) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const result = await (path.endsWith('/decide') ? ticketing.decideOnline(session, body) : path.endsWith('/suspend') ? ticketing.suspendOnline(session, body) : ticketing.proposeOnline(session, body));
          return respond(res, 200, { online: result, drawerUrl: itemUrl(result.id) });
        }
        case '/v1/ticketing/items':
        case '/v1/ticketing/tariffs':
        case '/v1/ticketing/tariffs/approve': {
          if (!ticketing) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/ticketing/items') {
            const item = await ticketing.create(session, body);
            return respond(res, 201, { item, drawerUrl: itemUrl(item.id) });
          }
          const approval = path.endsWith('/approve');
          const tariff = await (approval ? ticketing.approve(session, body) : ticketing.propose(session, body));
          return respond(res, approval ? 200 : 201, { tariff, drawerUrl: itemUrl(tariff.itemId) });
        }
        case '/v1/registry/administrator':
        case '/v1/registry/officer':
        case '/v1/registry/temples':
        case '/v1/registry/amendments':
        case '/v1/registry/amendments/return':
        case '/v1/registry/changes':
        case '/v1/registry/changes/approve':
        case '/v1/registry/changes/reject':
        case '/v1/registry/changes/withdraw':
        case '/v1/registry/module/request':
        case '/v1/registry/module/setup':
        case '/v1/registry/module/submit': {
          if (!registry) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/registry/officer' || path === '/v1/registry/administrator') {
            const result = await registry.nominateOfficer(session, body, path.endsWith('/administrator'));
            return respond(res, 201, { ...result, drawerUrl: entryUrl(result.templeId) });
          }
          if (path === '/v1/registry/temples') {
            const result = await registry.proposeOnboarding(session, body);
            return respond(res, 201, { ...result, drawerUrl: changeUrl(result.change) });
          }
          if (path === '/v1/registry/amendments' || path === '/v1/registry/amendments/return') {
            const result = path.endsWith('/return') ? await registry.returnForCorrection(session, body) : await registry.proposeAmendment(session, body);
            const { active } = await access.profile(session);
            return respond(res, path.endsWith('/return') ? 200 : 201, { ...result, drawerUrl: active?.workspace === 'temple' ? templeProfileUrl : ministryProfileUrl(result.templeId) });
          }
          if (path.startsWith('/v1/registry/module/')) {
            const step = path.slice('/v1/registry/module/'.length);
            const result = await (step === 'request' ? registry.request(session, body) : step === 'setup' ? registry.saveSetup(session, body) : registry.submit(session, body));
            return respond(res, 200, { ...result, drawerUrl: templeSettingsUrl });
          }
          if (path === '/v1/registry/changes') {
            const result = await registry.proposeTicketing(session, body);
            // ML-1: the sole Ministry officer's one-step decision (src/eticket-path.ts): his proposal, then his approval.
            if (body.approveNow === 'yes' && (await access.profile(session)).active?.soleOfficer) {
              const decided = await registry.approve(session, { change: result.change, reason: body.reason });
              return respond(res, 200, { ...decided, drawerUrl: '/ministry/approvals' });
            }
            return respond(res, 201, { ...result, drawerUrl: entryUrl(result.templeId) });
          }
          const result = path.endsWith('/approve') ? await registry.approve(session, body)
            : path.endsWith('/reject') ? await registry.reject(session, body) : await registry.withdraw(session, body);
          const { active } = await access.profile(session);
          const profileBack = body.back === 'profile';
          return respond(res, 200, { ...result, drawerUrl: active?.workspace === 'temple' ? (profileBack ? templeProfileUrl : templeSettingsUrl) : profileBack ? ministryProfileUrl(result.templeId) : entryUrl(result.templeId) });
        }
        case '/v1/admission/exceptions':
        case '/v1/admission/exceptions/decide': {
          if (!admission) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/admission/exceptions') return respond(res, 201, { exception: await admission.requestException(session, body), drawerUrl: exceptionsUrl });
          return respond(res, 200, { exception: await admission.decideException(session, body), drawerUrl: exceptionsUrl });
        }
        case '/v1/gate-devices/quarantine/clear':
          if (!gateDevices) throw new AccessError(404, 'not_found');
          return respond(res, 200, await gateDevices.clearQuarantineLocal(session, await json(req)));
        case '/v1/gate-devices/quarantine/resolve':
          if (!gateDevices) throw new AccessError(404, 'not_found');
          return respond(res, 200, { quarantine: await gateDevices.resolveQuarantine(session, await json(req)), drawerUrl: exceptionsUrl });
        case '/v1/devices/printers/agent-code': {
          if (!printAgents) throw new AccessError(404, 'not_found');
          return respond(res, 201, await printAgents.issueCode(session, await json(req)));
        }
        case '/v1/gate-devices/codes':
        case '/v1/gate-devices/codes/cancel':
        case '/v1/gate-devices/rotate':
        case '/v1/gate-devices/enroll':
        case '/v1/gate-devices/revoke':
        case '/v1/admission/batches': {
          if (!gateDevices) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/gate-devices/codes') return respond(res, 201, await gateDevices.issueCode(session, body));
          if (path === '/v1/gate-devices/codes/cancel') return respond(res, 200, { ...await gateDevices.cancelCode(session, body), drawerUrl: body.returnTo === 'gates' ? '/temple/counters?tab=gates' : devicesUrl });
          if (path === '/v1/gate-devices/rotate') { const device = await gateDevices.rotateKey(session, body); return respond(res, 200, { device }); }
          if (path === '/v1/gate-devices/enroll') return respond(res, 201, { device: await gateDevices.enroll(session, body) });
          if (path === '/v1/gate-devices/revoke') return respond(res, 200, { device: await gateDevices.revoke(session, body), drawerUrl: body.returnTo === 'gates' ? '/temple/counters?tab=gates' : devicesUrl });
          return respond(res, 200, await gateDevices.submitBatch(session, body));
        }
        // MA-1: one step to a working counter. Outside production the counter gets the built-in test printer, so nobody sets up devices first.
        case '/v1/counters/create':
        case '/v1/counters/assign': {
          if (!deviceAdmin) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const person = typeof body.person === 'string' ? body.person.trim() : '';
          if (path === '/v1/counters/assign') {
            const r = await access.assignCounter(session, { person, station: String(body.counter ?? '') });
            return respond(res, 200, { ...r, drawerUrl: body.returnTo === 'counters' ? '/temple/counters?counter=' + encodeURIComponent(String(body.counter ?? '')) : '/temple/counters' });
          }
          const counterId = 'counter-' + printKey().slice(0, 8);
          const counter = await deviceAdmin.registerCounter(session, { id: counterId, name: body.name });
          if (process.env.MYPRAYER_TEST_PRINTER === 'local') {
            const printer = await deviceAdmin.registerPrinter(session, { id: counterId + '-printer', name: String(counter.name).slice(0, 50) + ' printer', adapter: 'local-test' });
            await deviceAdmin.assignPrinter(session, { printer: printer.id, counter: counter.id, version: printer.version, reason: 'Printer for the new counter' });
          }
          const assignment = person ? await access.assignCounter(session, { person, station: counter.id }) : null;
          return respond(res, 201, { counter, assignment, drawerUrl: '/temple/counters' });
        }
        case '/v1/devices/counters/offerings':
        case '/v1/devices/counters':
        case '/v1/devices/printers':
        case '/v1/devices/printers/assign':
        case '/v1/devices/counters/remove':
        case '/v1/devices/printers/remove':
        case '/v1/devices/status': {
          if (!deviceAdmin) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const result = path === '/v1/devices/counters/offerings' ? { counter: await deviceAdmin.assignOfferings(session, body) }
            : path === '/v1/devices/counters' ? { counter: await deviceAdmin.registerCounter(session, body) }
            : path === '/v1/devices/printers' ? { printer: await deviceAdmin.registerPrinter(session, body) }
            : path === '/v1/devices/printers/assign' ? { printer: await deviceAdmin.assignPrinter(session, body) }
            : path === '/v1/devices/printers/remove' ? { printer: await deviceAdmin.removePrinter(session, body) }
            : path === '/v1/devices/counters/remove' ? { counter: await deviceAdmin.removeCounter(session, body, async () => {
              const r = await access.releaseCounter(session, { station: String(body.counter ?? body.id ?? '') });
              if (!('released' in r)) throw new AccessError(503, 'lifecycle_unavailable');
              return r;
            }) }
            : { device: await deviceAdmin.setStatus(session, body) };
          // CR-1: forms in the Counters page panel return to that counter's panel (or to the list once it is removed).
          const panelOf = String(body.counter ?? body.id ?? '');
          // PR-1: forms in the Printers tab return to that printer's panel (or the tab once it is removed).
          const printerOf = String(body.printer ?? (body.kind === 'printer' ? body.id : '') ?? '');
          const back = body.returnTo === 'counters' ? (path.endsWith('/remove') ? '/temple/counters' : '/temple/counters?counter=' + encodeURIComponent(panelOf))
            : body.returnTo === 'printers' ? '/temple/counters?tab=printers' + (path.endsWith('/remove') || !printerOf ? '' : '&printer=' + encodeURIComponent(printerOf)) : null;
          return respond(res, path.endsWith('/counters') || path.endsWith('/printers') ? 201 : 200, { ...result, drawerUrl: back ?? (path.endsWith('/offerings')
            ? '/temple/counter/tickets?counter='+encodeURIComponent(String(body.counter)) : devicesUrl) });
        }
        case '/v1/funds/ledger/export': {
          // SH-02: fund journal export to the local accounts sandbox (pilot codes; departmental destination refused).
          if (!funds?.books) throw new AccessError(404, 'not_found');
          const r = await funds.books.exportLedger(session, await json(req));
          return respond(res, r.replayed ? 200 : 201, { ...r, drawerUrl: '/temple/donations/ledger' });
        }
        case '/v1/hundi/schedule':
        case '/v1/hundi/schedule/decide': {
          // Red Team Phase 4 round 2: opening schedule per box and the banking deadline (src/hundi-schedule.ts): administrator proposes, EO decides.
          if (!funds?.schedule) throw new AccessError(404, 'not_found');
          const body = await json(req);
          await refuseForeignTemple(access, session, body);
          const result = path === '/v1/hundi/schedule' ? await funds.schedule.propose(session, body) : await funds.schedule.decide(session, body);
          return respond(res, 200, { schedule: result, drawerUrl: hundiUrl });
        }
        case '/v1/funds/online':
        case '/v1/funds/online/decide':
        case '/v1/funds/online/suspend': {
          // Red Team Phase 4: online giving per fund (src/fund-online.ts): administrator asks, EO approves, DC decides; the EO may stop one fund at once.
          if (!funds?.online) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const result = path === '/v1/funds/online' ? await funds.online.propose(session, body) : path.endsWith('/decide') ? await funds.online.decide(session, body) : await funds.online.suspend(session, body);
          return respond(res, 200, { online: result, drawerUrl: fundsListUrl });
        }
        case '/v1/funds/heads':
        case '/v1/funds/heads/decide':
        case '/v1/funds/heads/withdraw': {
          // TF-1: temple-managed funds (src/fund-heads.ts).
          if (!funds?.heads) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const request = path === '/v1/funds/heads' ? await funds.heads.propose(session, body) : path === '/v1/funds/heads/decide' ? await funds.heads.decide(session, body) : await funds.heads.withdraw(session, body);
          return respond(res, path === '/v1/funds/heads' ? 201 : 200, { request, drawerUrl: fundsListUrl });
        }
        case '/v1/funds/module/propose':
        case '/v1/funds/module/decide':
        case '/v1/funds/donations':
        case '/v1/funds/donations/donor':
        case '/v1/funds/remittances':
        case '/v1/funds/remittances/review': {
          if (!funds) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path.startsWith('/v1/funds/donations') || path.startsWith('/v1/funds/remittances')) await refuseForeignTemple(access, session, body);
          const f = funds.donations;
          if (path === '/v1/funds/module/propose') return respond(res, 201, { change: await f.proposeModule(session, body), drawerUrl: ministryFundsUrl });
          if (path === '/v1/funds/module/decide') return respond(res, 200, { change: await f.decideModule(session, body), drawerUrl: ministryFundsUrl });
          if (path === '/v1/funds/donations') {
            const result = await f.issueDonation(session, body);
            return respond(res, result.replayed ? 200 : 201, { ...result, drawerUrl: receiptUrl(result.receipt.id) });
          }
          if (path === '/v1/funds/donations/donor') return respond(res, 200, await f.donorDetail(session, body));
          if (path === '/v1/funds/remittances') { const remittance = await f.recordRemittance(session, body); await funds.alerts?.sweep().catch(() => undefined); return respond(res, 201, { remittance, drawerUrl: reconcileUrl }); }
          const reviewed = await f.reviewRemittance(session, body);
          await funds.alerts?.sweep().catch(() => undefined);
          return respond(res, 200, { remittance: reviewed, drawerUrl: reconcileUrl });
        }
        case '/v1/hospitality/module/propose':
        case '/v1/hospitality/module/decide':
        case '/v1/hospitality/rates':
        case '/v1/hospitality/rates/decide':
        case '/v1/accommodation/facilities':
        case '/v1/accommodation/room-types':
        case '/v1/accommodation/room-types/update':
        case '/v1/accommodation/bookings':
        case '/v1/accommodation/bookings/check-in':
        case '/v1/accommodation/bookings/check-out':
        case '/v1/accommodation/bookings/cancel':
        case '/v1/accommodation/blocks':
        case '/v1/accommodation/blocks/decide':
        case '/v1/accommodation/blocks/release':
        case '/v1/prasada/offerings':
        case '/v1/prasada/slots':
        case '/v1/prasada/stock':
        case '/v1/prasada/coupons':
        case '/v1/prasada/fulfil':
        case '/v1/prasada/coupons/cancel': {
          if (!hospitality) throw new AccessError(404, 'not_found');
          const body = await json(req);
          // Phase 6 round 3: a request that names another temple than the one the session works in is refused, never silently done at the working temple.
          if (/^\/v1\/(prasada|accommodation)\//.test(path)) await refuseForeignTemple(access, session, body);
          const acc = hospitality.accommodation, pr = hospitality.prasada;
          switch (path) {
            case '/v1/hospitality/module/propose': { const change = await acc.core.proposeModule(session, body); return respond(res, 201, { change, drawerUrl: isCapability(change.module) ? ministryInstitutionsUrl : change.module === 'grievances' ? ministryGrievancesUrl : change.module === 'sanitation' ? '/ministry/sanitation' : change.module === 'governance' ? '/ministry/governance' : change.module === 'festivals' ? ministryFestivalsUrl : change.module === 'amenities' ? '/ministry/amenities' : change.module === 'heritage' ? '/ministry/heritage' : change.module === 'tenders' ? '/ministry/tenders' : change.module === 'oversight' ? '/ministry/oversight' : ministryHospitalityUrl }); }
            case '/v1/hospitality/module/decide': { const change = await acc.core.decideModule(session, body); return respond(res, 200, { change, drawerUrl: body.returnTo === 'module-catalogue' ? '/ministry/modules?temple=' + encodeURIComponent(change.templeId) : isCapability(change.module) ? ministryInstitutionsUrl : change.module === 'grievances' ? ministryGrievancesUrl : change.module === 'sanitation' ? '/ministry/sanitation' : change.module === 'governance' ? '/ministry/governance' : change.module === 'festivals' ? ministryFestivalsUrl : change.module === 'amenities' ? '/ministry/amenities' : change.module === 'heritage' ? '/ministry/heritage' : change.module === 'tenders' ? '/ministry/tenders' : change.module === 'oversight' ? '/ministry/oversight' : ministryHospitalityUrl }); }
            case '/v1/hospitality/rates': { const rate = await acc.core.proposeRate(session, body); return respond(res, 201, { rate, drawerUrl: rate.module === 'accommodation' ? accommodationUrl : prasadaUrl }); }
            case '/v1/hospitality/rates/decide': { const rate = await acc.core.decideRate(session, body); return respond(res, 200, { rate, drawerUrl: rate.module === 'accommodation' ? accommodationUrl : prasadaUrl }); }
            case '/v1/accommodation/facilities': return respond(res, 201, { facility: await acc.createFacility(session, body), drawerUrl: accommodationUrl + '/setup' });
            case '/v1/accommodation/room-types': return respond(res, 201, { roomType: await acc.createRoomType(session, body), drawerUrl: accommodationUrl + '/setup' });
            case '/v1/accommodation/room-types/update': return respond(res, 200, { roomType: await acc.updateRoomType(session, body), drawerUrl: accommodationUrl + '/setup' });
            case '/v1/accommodation/bookings': {
              const result = await acc.book(session, body);
              return respond(res, result.replayed ? 200 : 201, { ...result, drawerUrl: bookingUrl(result.booking.id) });
            }
            case '/v1/accommodation/blocks': return respond(res, 201, { block: await acc.requestBlock(session, body), drawerUrl: accommodationUrl });
            case '/v1/accommodation/blocks/decide': return respond(res, 200, { block: await acc.decideBlock(session, body), drawerUrl: accommodationUrl });
            case '/v1/accommodation/blocks/release': return respond(res, 200, { block: await acc.releaseBlock(session, body), drawerUrl: accommodationUrl });
            case '/v1/prasada/offerings': return respond(res, 201, { offering: await pr.createOffering(session, body), drawerUrl: prasadaUrl + '/setup' });
            case '/v1/prasada/slots': { const slot = await pr.createSlot(session, body); return respond(res, 201, { slot, drawerUrl: prasadaUrl + '/setup?day=' + slot.date }); }
            case '/v1/prasada/stock': { const slot = await pr.recordStock(session, body); return respond(res, 200, { slot, drawerUrl: prasadaUrl + '/setup?day=' + slot.date }); }
            case '/v1/prasada/coupons': {
              const result = await pr.issue(session, body);
              return respond(res, result.replayed ? 200 : 201, { ...result, drawerUrl: body.returnTo === 'give' ? '/temple/prasada/give?done=' + encodeURIComponent(result.coupon.number) : couponUrl(result.coupon.id) });
            }
            case '/v1/prasada/fulfil': { const result = await pr.fulfil(session, body); return respond(res, 200, { ...result, drawerUrl: body.returnTo === 'serve' ? '/temple/prasada/serve?done=' + encodeURIComponent(result.coupon.number) : couponUrl(result.coupon.id) }); }
            case '/v1/prasada/coupons/cancel': { const result = await pr.cancel(session, body); return respond(res, 200, { ...result, drawerUrl: body.returnTo === 'serve' ? '/temple/prasada/serve?done=' + encodeURIComponent(result.coupon.number) : couponUrl(result.coupon.id) }); }
          }
          // Check-in, check-out and cancellation of a booking.
          const result = path === '/v1/accommodation/bookings/check-in' ? await acc.checkIn(session, body) : path === '/v1/accommodation/bookings/check-out' ? await acc.checkOut(session, body) : await acc.cancel(session, body);
          return respond(res, 200, { ...result, drawerUrl: bookingUrl(result.booking.id) });
        }
        case '/v1/hundi/boxes':
        case '/v1/hundi/openings':
        case '/v1/hundi/openings/count':
        case '/v1/hundi/openings/witness':
        case '/v1/hundi/openings/finalize':
        case '/v1/hundi/openings/remit':
        case '/v1/hundi/exceptions/review':
        case '/v1/hundi/valuables/custody': {
          if (!funds) throw new AccessError(404, 'not_found');
          const body = await json(req);
          await refuseForeignTemple(access, session, body);
          const h = funds.hundi;
          if (path === '/v1/hundi/boxes') return respond(res, 201, { box: await h.registerBox(session, body), drawerUrl: hundiUrl });
          if (path === '/v1/hundi/openings') {
            const result = await h.open(session, body);
            await funds.alerts?.sweep().catch(() => undefined);
            return respond(res, result.replayed ? 200 : 201, { ...result, drawerUrl: openingUrl(result.opening.id) });
          }
          if (path === '/v1/hundi/valuables/custody') return respond(res, 200, { valuable: await h.custody(session, body), drawerUrl: hundiUrl });
          const opening = path === '/v1/hundi/openings/count' ? body.intent === 'draft' ? await h.saveDraft(session, body) : await h.count(session, body) : path === '/v1/hundi/openings/witness' ? await h.witness(session, body)
            : path === '/v1/hundi/openings/finalize' ? await h.finalize(session, body) : path === '/v1/hundi/openings/remit' ? await h.remit(session, body) : await h.review(session, body);
          await funds.alerts?.sweep().catch(() => undefined);
          return respond(res, 200, { opening, drawerUrl: openingUrl(opening.id) });
        }
        case '/v1/assets/evidence': {
          // Raw evidence photo body for an asset step (verification or fault) or a work order repair, read up to the size limit plus one byte.
          if (!hospitality) throw new AccessError(404, 'not_found');
          const declared = req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
          const chunks: Buffer[] = [];
          let length = 0;
          const cap = 5 * 1024 * 1024 + 1;
          for await (const chunk of req as AsyncIterable<Buffer>) {
            const room = cap - length;
            if (room <= 0) break;
            chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
            length += Math.min(chunk.length, room);
          }
          const params = new URL(req.url ?? '', 'http://local').searchParams;
          const result = await hospitality.assets.attachEvidence(session, { asset: params.get('asset'), workOrder: params.get('workOrder'), purpose: params.get('purpose') }, declared, Buffer.concat(chunks));
          return respond(res, result.replayed ? 200 : 201, { ...result, drawerUrl: result.workOrderId ? workOrderUrl(result.workOrderId) : assetUrl(result.assetId) });
        }
        case '/v1/accommodation/guest-documents': {
          // M06-02: raw guest document picture for a booking, read up to the size limit plus one byte.
          if (!hospitality) throw new AccessError(404, 'not_found');
          const declared = req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
          const chunks: Buffer[] = [];
          let length = 0;
          const cap = 8 * 1024 * 1024 + 1;
          for await (const chunk of req as AsyncIterable<Buffer>) {
            const room = cap - length;
            if (room <= 0) break;
            chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
            length += Math.min(chunk.length, room);
          }
          const params = new URL(req.url ?? '', 'http://local').searchParams;
          const result = await hospitality.guestDocuments.attach(session, { booking: params.get('booking'), docType: params.get('docType'), sample: params.get('sample') }, declared, Buffer.concat(chunks));
          return respond(res, result.replayed ? 200 : 201, { ...result, drawerUrl: '/temple/devotee/guest-documents/' + result.document.id });
        }
        case '/v1/sanitation/evidence': {
          // Raw evidence photo body for a sanitation step (completion, inspection, reinspection or a corrective action), up to the limit plus one byte.
          if (!hospitality) throw new AccessError(404, 'not_found');
          const declared = req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
          const chunks: Buffer[] = [];
          let length = 0;
          const cap = 5 * 1024 * 1024 + 1;
          for await (const chunk of req as AsyncIterable<Buffer>) {
            const room = cap - length;
            if (room <= 0) break;
            chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
            length += Math.min(chunk.length, room);
          }
          const params = new URL(req.url ?? '', 'http://local').searchParams;
          const result = await hospitality.sanitation.attachEvidence(session, { round: params.get('round'), action: params.get('action'), purpose: params.get('purpose'), item: params.get('item') }, declared, Buffer.concat(chunks));
          return respond(res, result.replayed ? 200 : 201, { ...result, drawerUrl: result.actionId ? sanitationActionUrl(result.actionId) : sanitationRoundUrl(result.roundId) });
        }
        case '/v1/funds/donations/image':
        case '/v1/hundi/openings/image': {
          // Raw image body, read up to the size limit plus one byte (an oversized upload is refused and audited without buffering it).
          if (!funds?.images) throw new AccessError(404, 'not_found');
          const declared = req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
          const chunks: Buffer[] = [];
          let length = 0;
          const cap = 5 * 1024 * 1024 + 1;
          for await (const chunk of req as AsyncIterable<Buffer>) {
            const room = cap - length;
            if (room <= 0) break;
            chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
            length += Math.min(chunk.length, room);
          }
          const params = new URL(req.url ?? '', 'http://local').searchParams;
          const kind = path === '/v1/funds/donations/image' ? 'donation' as const : 'hundi' as const;
          const result = await funds.images.attach(session, kind, params.get(kind === 'donation' ? 'receipt' : 'opening'), declared, Buffer.concat(chunks));
          return respond(res, result.replayed ? 200 : 201, { image: { version: result.image.version, width: result.image.width, height: result.image.height, size: result.image.size,
            contentType: result.image.contentType }, replayed: result.replayed, drawerUrl: kind === 'donation' ? receiptUrl(result.id) : openingUrl(result.id) });
        }
        case '/v1/funds/corrections':
        case '/v1/funds/returns':
        case '/v1/funds/returns/link':
        case '/v1/funds/corrections/decide':
        case '/v1/hundi/adjustments':
        case '/v1/hundi/boxes/update':
        case '/v1/funds/certificates':
        case '/v1/funds/certificates/decide':
        case '/v1/funds/certificates/revoke':
        case '/v1/hundi/valuables/transfer':
        case '/v1/hundi/valuables/transfer/accept':
        case '/v1/hundi/valuables/value':
        case '/v1/hundi/valuables/verify':
        case '/v1/hundi/valuables/disposal':
        case '/v1/hundi/valuables/disposal/decide':
        case '/v1/funds/alerts/acknowledge':
        case '/v1/dev/funds/alerts/sweep': {
          if (!funds) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path !== '/v1/dev/funds/alerts/sweep') await refuseForeignTemple(access, session, body);
          const sweep = async () => { await funds.alerts?.sweep().catch(() => undefined); };
          const need = <T>(service: T | undefined): T => { if (!service) throw new AccessError(404, 'not_found'); return service; };
          if (path === '/v1/dev/funds/alerts/sweep') {
            // Local demo only (tests and the browser journey): run the escalation sweep now, as the periodic timer would.
            if (!funds.devAlertSweep || !funds.alerts) throw new AccessError(404, 'not_found');
            await access.profile(session);
            return respond(res, 200, await funds.alerts.sweep());
          }
          if (path === '/v1/funds/corrections') { const c = await need(funds.corrections).requestDonation(session, body); return respond(res, 201, { correction: c, drawerUrl: receiptUrl(c.target) }); }
          if (path === '/v1/funds/returns') { const c = await need(funds.corrections).requestReturn(session, body); return respond(res, 201, { correction: c, drawerUrl: receiptUrl(c.target) }); }
          if (path === '/v1/funds/returns/link') { const c = await need(funds.corrections).linkReplacement(session, body); return respond(res, 200, { correction: c, drawerUrl: receiptUrl(c.target) }); }
          if (path === '/v1/hundi/adjustments') { const c = await need(funds.corrections).requestAdjustment(session, body); return respond(res, 201, { correction: c, drawerUrl: openingUrl(c.target) }); }
          if (path === '/v1/funds/corrections/decide') {
            const c = await need(funds.corrections).decide(session, body);
            await sweep();
            return respond(res, 200, { correction: c, drawerUrl: c.kind === 'hundi_adjustment' ? openingUrl(c.target) : receiptUrl(c.result?.id ?? c.target) });
          }
          if (path === '/v1/hundi/boxes/update') return respond(res, 200, { box: await need(funds.corrections).updateBox(session, body), drawerUrl: hundiUrl });
          if (path === '/v1/funds/certificates') { const c = await need(funds.certificates).request(session, body); return respond(res, 201, { certificate: c, drawerUrl: receiptUrl(c.receiptId) }); }
          if (path === '/v1/funds/certificates/decide') return respond(res, 200, { certificate: await need(funds.certificates).decide(session, body), drawerUrl: '/temple/donations/certificates' });
          if (path === '/v1/funds/certificates/revoke') return respond(res, 200, { certificate: await need(funds.certificates).revoke(session, body), drawerUrl: '/temple/donations/certificates' });
          if (path === '/v1/funds/alerts/acknowledge') return respond(res, 200, { alert: await need(funds.alerts).acknowledge(session, body) });
          const v = need(funds.valuables);
          const valuable = path === '/v1/hundi/valuables/transfer' ? await v.transfer(session, body) : path === '/v1/hundi/valuables/transfer/accept' ? await v.acceptTransfer(session, body)
            : path === '/v1/hundi/valuables/value' ? await v.value(session, body) : path === '/v1/hundi/valuables/verify' ? await v.verify(session, body)
            : path === '/v1/hundi/valuables/disposal' ? await v.requestDisposal(session, body) : await v.decideDisposal(session, body);
          await sweep();
          return respond(res, 200, { valuable, drawerUrl: '/temple/hundi/valuables/' + encodeURIComponent(valuable.id) });
        }
        case '/v1/refunds/request':
        case '/v1/refunds/decide':
        case '/v1/refunds/retry':
        case '/v1/dev/refund-provider/next': {
          if (!refunds || !bookings) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/dev/refund-provider/next') {
            if (!refunds.scriptProvider || !['refunded', 'decline', 'timeout_after_payout'].includes(String(body.outcome))) throw new AccessError(404, 'not_found');
            refunds.scriptProvider(String(body.outcome));
            return respond(res, 200, { scripted: body.outcome });
          }
          if (path === '/v1/refunds/request') {
            const refund = await refunds.request(session, body);
            const hold = await bookings.holdForOrder(session, refund.orderId);
            return respond(res, 201, { refund, ...(hold ? { drawerUrl: holdUrl(hold) } : {}) });
          }
          const refund = path === '/v1/refunds/decide' ? await refunds.decide(session, body) : await refunds.retry(session, body);
          return respond(res, 200, { refund, drawerUrl: refundsUrl });
        }
        case '/v1/admission/scan':
        case '/v1/admission/replay': {
          if (!admission) throw new AccessError(404, 'not_found');
          const body = await json(req, 200000);
          return respond(res, 200, path === '/v1/admission/scan' ? await admission.scan(session, body) : await admission.replay(session, body));
        }
        case '/v1/ticketing/receipts/image': {
          // Raw image body (not JSON): read at most the size limit plus one byte, so an oversized upload is refused (and audited) without
          // buffering it. The upload is validated, decoded and re-encoded server-side (src/receipt-image-process.ts); it is never stored.
          if (!printing || !bookings) throw new AccessError(404, 'not_found');
          const declared = req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
          const chunks: Buffer[] = [];
          let length = 0;
          const cap = printing.imageLimits.maxBytes + 1;
          for await (const chunk of req as AsyncIterable<Buffer>) {
            const room = cap - length;
            if (room <= 0) break;
            chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
            length += Math.min(chunk.length, room);
          }
          const receiptRef = new URL(req.url ?? '', 'http://local').searchParams.get('receipt');
          const result = await printing.attachImage(session, receiptRef, declared, Buffer.concat(chunks));
          const receipt = await bookings.holdForOrder(session, result.orderId);
          return respond(res, result.replayed ? 200 : 201, { image: { version: result.image.version, width: result.image.width, height: result.image.height,
            size: result.image.size, contentType: result.image.contentType }, replayed: result.replayed, ...(receipt ? { drawerUrl: holdUrl(receipt) } : {}) });
        }
        case '/v1/ticketing/prints':
        case '/v1/ticketing/reprints':
        case '/v1/ticketing/reprints/decide':
        case '/v1/ticketing/reprints/print':
        case '/v1/ticketing/print-jobs/retry':
        case '/v1/dev/test-printer/next': {
          if (!printing || !bookings) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/ticketing/reprints/decide') {
            const request = await printing.decideReprint(session, body);
            return respond(res, 200, { request, drawerUrl: reprintsUrl });
          }
          if (path === '/v1/dev/test-printer/next') return respond(res, 200, await printing.scriptTestPrinter(session, body));
          const result = path === '/v1/ticketing/prints' ? await printing.printOriginals(session, body)
            : path === '/v1/ticketing/reprints/print' ? await printing.printReprint(session, body)
            : path === '/v1/ticketing/print-jobs/retry' ? await printing.retryJob(session, body)
            : { request: await printing.requestReprint(session, body) };
          const orderId = 'batch' in result ? result.batch.orderId : 'request' in result ? result.request.orderId : result.job.orderId;
          const hold = await bookings.holdForOrder(session, orderId);
          // A print job that reached the printer but failed is still a recorded job (2xx); the body carries its status.
          return respond(res, 'batch' in result && result.replayed ? 200 : 201, { ...result, ...(hold ? { drawerUrl: holdUrl(hold) } : {}) });
        }
        case '/v1/upi/setup/propose':
        case '/v1/upi/setup/decide':
        case '/v1/upi/setup/test': {
          if (!upiSetup) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const result = path === '/v1/upi/setup/propose' ? await upiSetup.propose(session, body) : path === '/v1/upi/setup/decide' ? await upiSetup.decide(session, body) : await upiSetup.test(session, body);
          return respond(res, path === '/v1/upi/setup/propose' ? 201 : 200, { ...result, drawerUrl: upiSetupUrl });
        }
        case '/v1/upi/check':
        case '/v1/upi/simulate':
        case '/v1/upi/qr': {
          // Start (or show again) the UPI QR for an open order of the caller's temple: a ticketing order (ticket lookup at that temple) or an
          // accommodation/prasada payment order (the hospitality payment read rule).
          if (!upi?.enabled) throw new AccessError(404, 'not_found');
          const body = await json(req);
          const kind = body.kind === 'ticketing' || body.kind === 'hospitality' ? body.kind : null;
          const orderId = typeof body.order === 'string' ? body.order : '';
          if (!kind || !orderId) throw new AccessError(400, 'invalid_request');
          let holdId: string | null = null;
          if (kind === 'ticketing') { holdId = bookings ? await bookings.holdForOrder(session, orderId) : null; if (!holdId) throw new AccessError(403, 'permission_denied'); }
          else if (!hospitality?.payments) throw new AccessError(404, 'not_found');
          else await hospitality.payments.order(session, orderId);
          const drawer = holdId ? { drawerUrl: holdUrl(holdId) } : {};
          if (path === '/v1/upi/check') return respond(res, 200, { ...(await upi.checkOne(orderId)), ...drawer });
          if (path === '/v1/upi/simulate') { if (!upi.simulator) throw new AccessError(404, 'not_found'); return respond(res, 200, { ...(await upi.simulate(orderId)), ...drawer }); }
          const actor = await access.activeActor(session);
          try {
            const link = await upi.startQr({ kind, orderId, by: actor.personId, ...(actor.synthetic ? { synthetic: true } : {}) });
            return respond(res, 200, { qr: { id: link.qrId, imageUrl: link.imageUrl, amountMinor: link.amountMinor, closeBy: link.closeBy, status: link.status }, ...drawer });
          } catch (error) { if (error instanceof UpiRefusal) throw new AccessError(error.status, error.message); throw error; }
        }
        case '/v1/ticketing/orders':
        case '/v1/ticketing/orders/cash-received':
        case '/v1/dev/payment-simulator': {
          if (!bookings) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/ticketing/orders') {
            const order = await bookings.createOrder(session, body);
            return respond(res, 201, { order, drawerUrl: holdUrl(order.holdId) });
          }
          const result = path === '/v1/ticketing/orders/cash-received' ? await bookings.cashReceived(session, body) : await bookings.simulate(session, body);
          const order = typeof body.order === 'string' ? await bookings.holdForOrder(session, body.order) : null;
          return respond(res, result.status, { ...result.body, ...(order ? { drawerUrl: holdUrl(order) } : {}) });
        }
        case '/v1/ticketing/slots':
        case '/v1/ticketing/slots/update':
        case '/v1/ticketing/holds':
        case '/v1/ticketing/holds/release': {
          if (!slots) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/ticketing/slots') {
            const slot = await slots.createSlot(session, body);
            return respond(res, 201, { slot, drawerUrl: slotsUrl(slot.itemId) });
          }
          if (path === '/v1/ticketing/slots/update') {
            const result = await slots.updateSlot(session, body);
            return respond(res, 200, { ...result, drawerUrl: slotUrl(result.slot) });
          }
          if (path === '/v1/ticketing/holds') {
            const result = await slots.createHold(session, body);
            return respond(res, result.replayed ? 200 : 201, { ...result, drawerUrl: holdUrl(result.hold.id) });
          }
          return respond(res, 200, { ...await slots.releaseHold(session, body), drawerUrl: counterUrl });
        }
        case '/v1/catalogue/definitions':
        case '/v1/catalogue/definitions/withdraw':
        case '/v1/catalogue/offerings/adopt':
        case '/v1/catalogue/offerings/submit':
        case '/v1/catalogue/offerings/review': {
          if (!offerings) throw new AccessError(404, 'not_found');
          const body = await json(req);
          if (path === '/v1/catalogue/definitions') {
            const result = await offerings.publish(session, body);
            return respond(res, 201, { ...result, drawerUrl: definitionUrl(result.definition) });
          }
          if (path === '/v1/catalogue/definitions/withdraw') {
            const result = await offerings.withdrawDefinition(session, body);
            return respond(res, 200, { ...result, drawerUrl: definitionUrl(result.definition) });
          }
          if (path === '/v1/catalogue/offerings/adopt') {
            const item = await offerings.adopt(session, body);
            return respond(res, 201, { item, drawerUrl: itemUrl(item.id) });
          }
          if (path === '/v1/catalogue/offerings/submit') {
            const result = await offerings.submit(session, body);
            return respond(res, 200, { ...result, drawerUrl: itemUrl(result.item) });
          }
          const result = await offerings.decide(session, body);
          return respond(res, 200, { ...result, drawerUrl: offeringUrl(result.item) });
        }
        case '/v1/access/check': {
          const body = await json(req);
          await access.authorize(session, field(body.permission, 120), {
            institution: field(body.institution, 120),
            station: body.station === undefined ? undefined : field(body.station, 120),
          });
          return respond(res, 200, { allowed: true });
        }
        case '/v1/sign-out':
          await access.logout(session, attempt);
          return respond(res, 200, { ok: true }, [cookie(staffCookie), cookie(attemptCookie)]);
        default:
          return respond(res, 404, { error: 'not_found' });
      }
    } catch (error) {
      if (error instanceof AccessError) return respond(res, error.status, { error: error.message, ...(typeof (error as { field?: unknown }).field === 'string' ? { field: (error as { field?: string }).field } : {}) });
      if (error instanceof Error && 'status' in error && error.status === 403) return respond(res, 403, { error: error.message });
      // Error class and numeric code only: messages can carry connection or record details.
      console.error('staff_access_request_failed', error instanceof Error ? error.name : typeof error, process.env.MYPRAYER_DEBUG_ERRORS ? (error as Error)?.stack : '', (error as { code?: unknown })?.code ?? '');
      return respond(res, 503, { error: 'access_service_unavailable' });
    }
    });
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  return server;
}
