// Staff and roster page (temple workspace). Renders the scoped view from access.rosterView and posts to the existing roster and
// lifecycle endpoints; every rule (scope, separation of duties, authority instruments, idempotency, session ending) stays in access.ts.
// Each propose form carries a request key minted for this page load, so a retried submission returns the same request.
import { randomBytes } from 'node:crypto';
import { escapeHtml, Panel, drawer as panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import { byKind, counterChecks } from './verification-rules.ts';
import { assignableRoles, isAuthorityPermission, isMinistryRole, isPrivilegedPermission, needsCase, needsStation, needsWorkOrder, roleTemplate } from './roles.ts';
import { roleLabel } from './module-milestones.ts';
import { orderFieldset } from './authority-order.ts';
import { approvalModules } from './module-approvers.ts';
import { directory, helpLine, nameOf, requestCard, stopsStrip } from './access-path.ts';
import type { People } from './eticket-path.ts';

type Recruit = { accountId: string; person: string; name: string; phone?: string; enrolled?: boolean; contractor?: { firm: string; duties: string[] }; addedBy?: string; addedAt?: Date; roles: string[] };
type View = {
  caps: { read: boolean; propose: boolean; vendor: boolean; confirm: boolean; approve: boolean; endSessions: boolean; offboard: boolean; add?: boolean };
  recruits?: Recruit[];
  requests: { id: string; state: string; subjectAccountId: string; subject: string; role: string; permissions: string[]; station?: string; validUntil: Date;
    ministryReview?:boolean; eoApprovedBy?:string; correction?:string; returnedBy?:string; proposedBy: string; firstHire?: boolean; verificationSkipped?: string; confirmedBy?: string; approvedBy?: string; rejectedBy?: string; exceptionOwner?: string; createdAt: Date; contract?: { rosterRef: string; duties: string[]; endsOn: Date } }[];
  staff: { accountId: string; person: string; assignmentId: string; role: string; station?: string; validUntil?: Date; self: boolean; delegatedBy?: string; modules?: string[]; contract?: { vendor: string; rosterRef: string; endsOn: Date } }[];
  delegable: string[]; maxDelegationDays?: number; handover?: string[];
  self: { eoFinal?:boolean; singleLine?: boolean; accountId: string; person: string; assignmentId: string; delegated: boolean; validUntil?: Date };
};
export const staffUrl = '/temple/staff';
// Counter and gate roles offered in the propose form (the roster this page manages). Vendors may only propose non-privileged roles.
const baseRoles = ['cashier', 'gate-verifier', 'ticketing-supervisor', 'accountant', 'works-contractor'];
const roleName = (r: string) => r === 'workflow-verifier' ? 'Workflow Verifier' : r[0].toUpperCase() + r.slice(1).replaceAll('-', ' ');
const day = (d?: Date) => d ? new Date(d).toISOString().slice(0, 10) : '—';
const key = () => 'ros-' + randomBytes(12).toString('base64url');
const stateTone: Record<string, 'ok' | 'warn' | 'danger' | 'neutral'> = { approved: 'ok', confirmed: 'neutral', proposed: 'neutral', exception: 'warn', rejected: 'danger' };
const form = (name: string, action: string, fields: string, label: string, extra = '') =>
  `<form class="inline-form" data-drawer-form data-form="${name}" action="${action}" method="post"${extra}>${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
const reasonSelect = (label: string, options: string[]) => `<label><span class="sr-only">${label}</span><select name="reason" required>` +
  options.map(o => `<option value="${o}">${o.replaceAll('_', ' ')}</option>`).join('') + '</select></label>';

// Contractor duties offered when adding a contractor (the temple's maintenance and cleaning contracts in the first instance).
const contractorDuties = ['Maintenance', 'Cleaning and sanitation', 'Electrical', 'Plumbing', 'Gardening'];
// Roles the temple's executive officer or access administrator may propose: every temple role. A vendor sponsor keeps the counter list.
const templeRoles = () => assignableRoles().filter(r => !isMinistryRole(r) && r !== 'executive-officer');

type Counters = {id:string;name:string}[];
const ministryCheck = '<label class="check"><input type="checkbox" name="ministryReview" value="yes"> Require Ministry approval after the Executive Officer</label>' +
  '<p class="hint">Leave unchecked for EO approval only. Once requested, district approval is mandatory.</p>';
// The same checkbox, with the district Deputy Commissioner named when the roster knows who it is (same field, same value).
const ministryCheckFor = (people: People) => {
  const dc = people['deputy-commissioner']?.[0];
  return !dc ? ministryCheck : '<label class="check"><input type="checkbox" name="ministryReview" value="yes"> Require Ministry approval after the Executive Officer</label>' +
    `<p class="hint">Leave unchecked for EO approval only. If ticked, the District Commissioner, ${escapeHtml(dc.name)}, must also approve.</p>`;
};
function addForm() {
  return `<form data-drawer-form data-form="staff-add" action="/v1/staff/accounts" method="post">` +
    `<label>Full name <input name="name" required minlength="3" maxlength="80" autocomplete="off"></label>` +
    `<label>Sign-in name <input name="login" required pattern="[a-z0-9][a-z0-9._\\-]{2,59}" maxlength="60" autocomplete="off" spellcheck="false" aria-describedby="staff-login-help"></label>` +
    `<p class="hint" id="staff-login-help">Lowercase letters, numbers, dot, dash or underscore, for example <code>ravi.kumar</code>.</p>` +
    `<label>Work mobile (optional) <input name="mobile" type="tel" inputmode="numeric" pattern="(\\+91)?[6-9][0-9]{9}" maxlength="13" autocomplete="off" aria-describedby="staff-mobile-help"></label>` +
    `<p class="hint" id="staff-mobile-help">10 digits, for example 9876543210. Colleagues see it so they can call about this person's work.</p>` +
    `<fieldset><legend>This person is</legend><label class="check"><input type="radio" name="kind" value="staff" checked> Temple staff</label>` +
    `<label class="check"><input type="radio" name="kind" value="contractor"> A contractor's worker (no approvals, money or staff powers)</label></fieldset>` +
    `<fieldset data-contractor-fields><legend>Contractor details (only for a contractor's worker)</legend>` +
    `<label>Contractor firm <input name="contractor.firm" maxlength="80" autocomplete="off"></label>` +
    contractorDuties.map(d => `<label class="check"><input type="checkbox" name="contractor.duties[]" value="${escapeHtml(d)}"> ${escapeHtml(d)}</label>`).join('') + `</fieldset>` +
    `<label>Temporary password <input type="password" name="password" required minlength="15" maxlength="256" autocomplete="new-password" aria-describedby="staff-password-help"></label>` +
    `<p class="hint" id="staff-password-help">Use at least 15 characters. Share the password privately.</p>` +
    `<label>Photo enrollment reference (optional) <input name="enrollment" pattern="[A-Za-z0-9_\\-]{6,120}" maxlength="120" autocomplete="off" spellcheck="false" aria-describedby="staff-enrollment-help"></label>` +
    `<p class="hint" id="staff-enrollment-help">Required for photo sign-in. You can record it later in People added.</p>` +
    `<p class="consequence">Sign-in requires an approved role.</p>` +
    `<button type="submit">Create account</button><p role="alert" data-form-error></p></form>`;
}
const addIntro = '<p class="ap-intro">Step 1. Create the person\'s sign-in. They cannot open anything yet: next you choose their role, then the Executive Officer approves it.</p>';

// Photo operators can record a reference without reading the staff roster.
export function enrollmentPage(temple: string) {
  return panel({id:'page-title',title:'Record staff photo enrollment',subtitle:temple,close:'/temple',
    body:'<form id="added-people" data-drawer-form data-form="staff-enrollment" data-specific-hint action="/v1/staff/enrollment" method="post">' +
      '<label>Staff sign-in name<input name="account" required autocomplete="off" spellcheck="false" maxlength="60"></label>' +
      '<label>Photo enrollment reference<input name="enrollment" required pattern="[A-Za-z0-9_\\-]{6,120}" maxlength="120" autocomplete="off" spellcheck="false"></label>' +
      '<p class="consequence">Only use a reference issued after photo capture. You cannot replace it here.</p>' +
      '<button type="submit">Record enrollment</button><p role="alert" data-form-error></p></form>'});
}

function recruitsTable(view: View) {
  const enrol = (r: Recruit) => `<form class="inline-form" data-drawer-form data-form="staff-enrollment" action="/v1/staff/enrollment" method="post">${hidden('account', r.accountId)}` +
    `<label>Photo enrollment reference for ${escapeHtml(r.name)} <input name="enrollment" required pattern="[A-Za-z0-9_\\-]{6,120}" maxlength="120" autocomplete="off" spellcheck="false"></label>` +
    `<button type="submit">Record enrollment</button><p role="alert" data-form-error></p></form>`;
  return table({ caption: 'People added at this temple', attrs: 'data-recruits', head: ['Name', 'Sign-in name', 'Type', 'Photo enrollment', 'Roles now', 'Next step'],
    rows: (view.recruits ?? []).map(r => [escapeHtml(r.name), `<code>${escapeHtml(r.person)}</code>`,
      r.contractor ? chip('Contractor', 'warn') + `<br><span class="muted">${escapeHtml(r.contractor.firm)} · ${escapeHtml(r.contractor.duties.join(', '))}</span>` : chip('Staff', 'neutral'),
      r.enrolled ? chip('Enrolled', 'ok') : '<details><summary>Record photo enrollment</summary>' + enrol(r) + '</details>',
      r.roles.length ? escapeHtml(r.roles.map(roleLabel).join(', ')) : '<span class="muted">No role yet</span>',
      view.requests.some(q => q.subject === r.person && ['proposed', 'confirmed', 'exception','ministry'].includes(q.state)) ? '<a href="#roster-requests">Track approval</a>'
        : `<a href="#propose-assignment" data-propose-for="${escapeHtml(r.accountId)}">${r.roles.length ? 'Propose another role' : 'Propose a role'}</a>`]),
    empty: 'Nobody added yet. Use Add a staff member above.' });
}

function proposeForm(view: View,counters:Counters, people: People = {}) {
  const counterRoles = view.caps.vendor ? baseRoles : [...templeRoles().filter(r => r !== 'workflow-verifier'), ...(view.self.eoFinal ? ['workflow-verifier'] : [])];
  const accounts = [...new Map([...view.staff.filter(s => !s.self).map(s => [s.accountId, s.person] as [string, string]),
    ...(view.recruits ?? []).map(r => [r.accountId, r.name + (r.contractor ? ' (contractor)' : '') + (r.roles.length ? '' : ' · no role yet')] as [string, string])]).entries()];
  const permissions = [...new Set(counterRoles.flatMap(r => [...roleTemplate(r,view.self.eoFinal)]))].sort();
  const cashier = new Set(roleTemplate('cashier'));
  const defaultEnd = new Date(Date.now() + 180 * 86400_000).toISOString().slice(0, 10);
  const fields = hidden('key',key()) +
    `<label>Person <input name="account" required maxlength="160" list="staff-accounts" autocomplete="off" spellcheck="false" aria-describedby="propose-person-help"></label>` +
    `<p class="hint" id="propose-person-help">Start typing their name and pick them from the list.</p>` +
    `<datalist id="staff-accounts">${accounts.map(([id, person]) => `<option value="${escapeHtml(id)}">${escapeHtml(person)}</option>`).join('')}</datalist>` +
    `<label>Role <select name="role">${counterRoles.map(r => `<option value="${r}"${roleTemplate(r,view.self.eoFinal).some(needsStation) ? ' data-needs-station' : ''}${r === 'cashier' ? ' selected' : ''}${[...roleTemplate(r,view.self.eoFinal)].some(isPrivilegedPermission) ? ' data-privileged' : ''}${needsWorkOrder(r) ? ' data-needs-ref="work"' : [...roleTemplate(r,view.self.eoFinal)].some(needsCase) ? ' data-needs-ref="case"' : ''}>${r === 'workflow-verifier' ? roleName(r) : escapeHtml(roleLabel(r))}</option>`).join('')}</select></label>` +
    (counterRoles.includes('workflow-verifier') ? '<p class="note" data-role-note="workflow-verifier" hidden>Choose the workflows this person can check and leave the station blank. Repeat for each verifier. If the maker of a request also holds this duty, their own requests skip verification and go straight to an independent approver.</p>' : '') +
    (!counters.length && counterRoles.includes('cashier') ? '<p class="note" data-role-note="cashier" hidden>No counter is registered at this temple yet. A cashier works at a registered counter: ask the E-ticket administrator to add one under E-tickets › Counters (/temple/counters), then choose it here.</p>' : '') +
    (counters.length ? `<label data-cashier-counter>Counter <select name="station" required><option value="">Choose a counter</option>${counters.map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.name===c.id ? c.id : c.name+" · "+c.id)}</option>`).join('')}</select></label>` : '') +
    `<label data-station>Counter or gate (station) <input name="station" maxlength="120" placeholder="counter-demo-02" autocomplete="off" spellcheck="false"></label>` +
    `<div data-work-ref hidden><label>Work or case reference <input name="workReference" maxlength="40" disabled autocomplete="off" spellcheck="false"></label>` +
    `<p class="hint" data-ref-kind="work">This role works only on jobs given to it. Enter the maintenance contract or work engagement it covers, for example MC-2026-01. The supervisor then assigns each work order to this person.</p>` +
    `<p class="hint" data-ref-kind="case">This role works only on cases given to it. Enter the case or assignment reference, for example GRV-DESK-2026 or TND-PANEL-2026. The help desk or tender officer then gives each case to this person.</p></div>` +
    `<label>Assignment ends <input type="date" name="validUntil" required value="${defaultEnd}"></label>` +
    `<details data-role-permissions><summary>Review permissions <span data-permission-count></span></summary><p class="hint">Untick any permissions this person does not need. Contractors cannot approve requests or manage staff.</p><fieldset><legend>Permissions for this role</legend>${permissions.map(p =>
      `<label class="check"><input type="checkbox" name="permissions[]" data-roles="${counterRoles.filter(r => roleTemplate(r,view.self.eoFinal).includes(p)).join(' ')}" value="${p}"${cashier.has(p) ? ' checked' : ''}> ${escapeHtml(p==='verify.tariffs'?'Seva and darshan prices':counterChecks.find(rule=>rule.permission===p)?.workflow ?? byKind.get(p.slice(7))?.workflow ?? p.replaceAll('.', ' ').replaceAll('_', ' '))}</label>`).join('')}</fieldset></details>` +
    (view.caps.vendor ? `<fieldset><legend>Contract</legend><label>Roster reference <input name="contract.rosterRef" required maxlength="80"></label>` +
      `<label>Duties (comma separated) <input data-rows="contract.duties" name="contract.duties" data-split="," required maxlength="400"></label>` +
      `<label>Contract ends <input type="date" name="contract.endsOn" required></label></fieldset>` : '') +
    ministryCheckFor(people) +
    '<p class="note" data-review-path aria-live="polite">After verification, the Executive Officer decides.</p>';
  return `<form data-drawer-form data-form="roster-propose" action="/v1/roster/propose" method="post">${fields}<button type="submit">Propose assignment</button><p role="alert" data-form-error></p></form>`;
}

// A role that makes decisions (signing off works, closing audit objections, approvals) needs the department's order for them.
// The approver records it here; without it the person gets the role but its decisions wait for an order.
export function roleOrderFields(role: string, permissions: string[]) {
  const decisions = permissions.filter(isAuthorityPermission);
  if (!decisions.length) return '';
  return `<details class="order-details"><summary>Department order for this role's decisions (${decisions.length})</summary>` +
    orderFieldset('Department order', `The ${roleLabel(role)} role decides: ${decisions.map(p => p.replaceAll('.', ' ')).join(', ')}. ` +
      'Enter the order that gives this person that authority. Leave it empty if there is none yet: the person gets the role, but these decisions stay unavailable.') + '</details>';
}

function requestActions(view: View, r: View['requests'][number], people: People = {}) {
  const out: string[] = [];
  const back: string[] = [];
  if ([r.subject,r.proposedBy,r.confirmedBy].includes(view.self.person)) return '';
  if (view.caps.confirm && r.state === 'proposed' && r.proposedBy !== view.self.person) out.push(form('roster-confirm', '/v1/roster/confirm', hidden('request', r.id), 'Confirm'));
  if (view.caps.approve && (r.state === 'confirmed' || r.state === 'exception') && r.confirmedBy !== view.self.person && r.proposedBy !== view.self.person) {
    out.push(form('roster-approve', '/v1/roster/approve', hidden('request', r.id) + (r.ministryReview ? '' : ministryCheckFor(people) + roleOrderFields(r.role,r.permissions)), r.ministryReview ? 'Approve and send to Ministry' : 'Approve'));
    back.push(form('roster-return','/v1/roster/return',hidden('request',r.id)+'<label>What needs correcting?<input required name="correction" maxlength="300"></label>','Return for correction'));
  }
  if ((view.caps.confirm && r.state === 'proposed') || (view.caps.approve && (r.state === 'confirmed' || r.state === 'exception')))
    back.push(form('roster-reject', '/v1/roster/reject', hidden('request', r.id), 'Reject'));
  if (view.caps.confirm && r.state === 'exception') back.push(form('roster-reroute', '/v1/roster/reroute', hidden('request', r.id), 'Re-route'));
  if (!out.length && !back.length) return '';
  // The viewer's one action leads; sending it back sits folded underneath so a slip cannot reject (same forms, same endpoints).
  return out.join('') + (back.length ? (out.length ? `<details class="decide-back"><summary>Send it back instead</summary>${back.join('')}</details>` : back.join('')) : '');
}

function staffActions(view: View, s: View['staff'][number], institution: string) {
  const out: string[] = [];
  if (s.self) return '<span class="muted">You</span>';
  if (view.caps.endSessions) out.push(form('end-sessions', '/v1/lifecycle/end-sessions', hidden('account', s.accountId) + hidden('institution', institution) +
    (s.station ? hidden('station', s.station) : '') + reasonSelect('Reason for ending sessions of ' + s.person, ['counter_handover', 'staff_transfer', 'suspension', 'offboarding']), 'End sessions'));
  if (view.caps.offboard && !s.delegatedBy) out.push(form('revoke-assignment', '/v1/lifecycle/revoke-assignment', hidden('account', s.accountId) + hidden('assignment', s.assignmentId) +
    reasonSelect('Reason for ending assignment ' + s.assignmentId, ['offboarding', 'staff_transfer', 'suspension', 'counter_handover']), 'End assignment'));
  if (s.delegatedBy && (s.delegatedBy === view.self.person || view.caps.offboard)) out.push(form('revoke-delegation', '/v1/lifecycle/revoke-delegation', hidden('account', s.accountId) + hidden('assignment', s.assignmentId), 'Withdraw acting assignment'));
  if (view.caps.vendor && s.contract) out.push(form('roster-withdraw', '/v1/roster/withdraw', hidden('account', s.accountId) + hidden('assignment', s.assignmentId), 'Withdraw from roster'));
  return out.join('');
}

// Module approvers (AL-2): who approves each module. The EO approves everything unless a module is handed to a named administrator; the
// EO can still decide it when that person is away. Shown to the EO (who can change it) and to everyone who reads the roster.
function moduleApproversSection(view: View, dir: ReturnType<typeof directory>) {
  const handed = view.staff.filter(s => s.modules?.length);
  const eoCan = !!view.handover?.length && !view.self.delegated;
  if (!eoCan && !handed.length) return '';
  const who = (person: string) => escapeHtml(dir.get(person)?.name ?? person);
  const rows = approvalModules.map(m => {
    const by = handed.filter(s => s.modules!.includes(m.key));
    const cell = by.length ? by.map(s => `${who(s.person)} until ${day(s.validUntil)}` + (eoCan || s.delegatedBy === view.self.person
      ? ' ' + form('revoke-delegation', '/v1/lifecycle/revoke-delegation', hidden('account', s.accountId) + hidden('assignment', s.assignmentId), 'Take back') : '')).join('<br>')
      : 'Executive Officer';
    return `<tr><td>${escapeHtml(m.label)}</td><td>${cell}</td></tr>`;
  }).join('');
  const people = [...new Map(view.staff.filter(s => !s.self && !s.delegatedBy && s.role !== 'executive-officer').map(s => [s.accountId, s.person])).entries()];
  const until = view.self.validUntil ? day(view.self.validUntil) : new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);
  const formHtml = eoCan ? `<form data-drawer-form data-form="module-approver" action="/v1/lifecycle/module-approver" method="post">` +
    `<label>Module <select name="module" required>${approvalModules.map(m => `<option value="${m.key}">${escapeHtml(m.label)}</option>`).join('')}</select></label>` +
    `<label>Approver <select name="account" required>${people.map(([id, person]) => `<option value="${escapeHtml(id)}">${who(person)}</option>`).join('')}</select></label>` +
    `<label>Until <input type="date" name="validUntil" required max="${until}"></label>` +
    `<label>Your order or letter reference <input name="instrument" required minlength="3" maxlength="120" autocomplete="off"></label>` +
    `<label>Why <input name="reason" required minlength="5" maxlength="200" autocomplete="off" placeholder="For example: leave from 1 to 15 January"></label>` +
    `<label>Confirm with your own password <input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>` +
    `<button type="submit">Hand over approvals</button><p role="alert" data-form-error></p></form>` : '';
  return `<h3 id="module-approvers">Who approves each module</h3><p class="ap-intro">The Executive Officer approves every module unless it is handed to a named person. ` +
    `That person approves the module's requests from their acting role; the Executive Officer can still decide them when they are away. Nobody approves the same request twice.</p>` +
    `<table class="data"><thead><tr><th>Module</th><th>Approved by</th></tr></thead><tbody>${rows}</tbody></table>` +
    (formHtml ? `<details class="ap-more"><summary>Hand a module's approvals to someone</summary>${formHtml}</details>` : '');
}

function delegateForm(view: View) {
  if (view.self.delegated) return '<p class="note">You are acting under a delegation, which cannot be delegated again.</p>';
  const accounts = [...new Map(view.staff.filter(s => !s.self).map(s => [s.accountId, s.person])).entries()];
  const max = new Date(Date.now() + (view.maxDelegationDays ?? 30) * 86400_000).toISOString().slice(0, 10);
  return `<form data-drawer-form data-form="delegate" action="/v1/lifecycle/delegate" method="post">` +
    `<label>Acting for you <select name="account" required>${accounts.map(([id, person]) => `<option value="${escapeHtml(id)}">${escapeHtml(person)}</option>`).join('')}</select></label>` +
    `<fieldset><legend>Permissions to delegate</legend><p class="hint">Deciding who gets a role stays with you and is not listed here. Decision powers can be handed over only while the department's order for them allows it.</p>${view.delegable.map(p => `<label class="check"><input type="checkbox" name="permissions[]" value="${escapeHtml(p)}"> ${escapeHtml(p)}</label>`).join('')}</fieldset>` +
    `<label>Ends <input type="date" name="validUntil" required max="${max}"></label>` +
    `<label>Instrument (order or letter reference) <input name="instrument" required minlength="3" maxlength="120" autocomplete="off"></label>` +
    `<label>Why <input name="reason" required minlength="5" maxlength="200" autocomplete="off" placeholder="For example: on leave from 1 to 15 January"></label>` +
    `<label>Confirm with your own password <input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>` +
    `<button type="submit">Delegate</button><p role="alert" data-form-error></p></form>`;
}

// People added who have no role yet, as cards with the one next step: choose a role (the same propose form, prefilled by name).
function recruitCards(view: View) {
  const waiting = (view.recruits ?? []).filter(r => !r.roles.length && !view.requests.some(q => q.subject === r.person && ['proposed', 'confirmed', 'exception', 'ministry'].includes(q.state)));
  if (!waiting.length) return '';
  return `<div class="ap-waiting"><p class="ap-intro"><b>Waiting for a role (${waiting.length}).</b> Pick a person to fill in the form below.</p><ul class="ap-people">` +
    waiting.map(r => `<li><span class="person-avatar" aria-hidden="true">${escapeHtml(r.name.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase())}</span>` +
      `<span><strong>${escapeHtml(r.name)}</strong><small>${r.contractor ? 'Contractor · ' + escapeHtml(r.contractor.firm) : 'Temple staff'}${r.phone ? ' · ' + escapeHtml(r.phone) : ''}</small></span>` +
      `<a class="button" href="#propose-assignment" data-propose-for="${escapeHtml(r.accountId)}">Choose a role for ${escapeHtml(r.name.split(' ')[0])}</a></li>`).join('') + '</ul></div>';
}

// Everyone at the temple, one row per person with their roles, phone and the access actions per role under "Manage access".
function peopleList(view: View, institution: string, dir: ReturnType<typeof directory>) {
  const byPerson = new Map<string, View['staff']>();
  for (const s of view.staff) byPerson.set(s.accountId, [...(byPerson.get(s.accountId) ?? []), s]);
  const rows = [...byPerson.values()].sort((a, b) => (dir.get(a[0]!.person)?.name ?? a[0]!.person).localeCompare(dir.get(b[0]!.person)?.name ?? b[0]!.person)).map(list => {
    const first = list[0]!, who = dir.get(first.person) ?? { name: first.person };
    const phone = 'phone' in who && who.phone ? `<a href="tel:+91${escapeHtml(String(who.phone))}">Call ${escapeHtml(String(who.phone).replace(/^(\d{5})(\d{5})$/, '$1 $2'))}</a>` : '';
    const manage = list.map(s => `<li><b>${escapeHtml(roleLabel(s.role))}</b>${s.delegatedBy ? ` <span class="muted">acting for ${escapeHtml(nameOf(dir, s.delegatedBy))}</span>` : ''}` +
      `<span class="muted">${s.station ? ' · counter or gate ' + escapeHtml(s.station) : ''}${s.validUntil ? ' · ends ' + escapeHtml(day(s.validUntil)) : ''}${s.contract ? ' · ' + escapeHtml(s.contract.vendor) + ' · ' + escapeHtml(s.contract.rosterRef) : ''}</span>` +
      `<div data-staff-actions="${escapeHtml(s.assignmentId)}">${staffActions(view, s, institution)}</div></li>`).join('');
    const actions = list.some(s => !s.self && (view.caps.endSessions || view.caps.offboard || s.delegatedBy || (view.caps.vendor && s.contract)));
    return `<li class="ap-person" data-person="${escapeHtml(first.person)}"><span class="person-avatar" aria-hidden="true">${escapeHtml(who.name.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase())}</span>` +
      `<div class="ap-person-body"><strong>${escapeHtml(who.name)}${first.self ? ' (you)' : ''}</strong> ${phone}<small>${escapeHtml([...new Set(list.map(s => roleLabel(s.role)))].join(' · '))}</small>` +
      `<details class="ap-more"><summary>${actions ? 'Manage access' : 'More details'} (${list.length} ${list.length === 1 ? 'role' : 'roles'})</summary><p class="muted">Sign-in name <code>${escapeHtml(first.person)}</code></p>` +
      `<ul class="ap-roles">${manage}</ul></details></div></li>`;
  });
  return `<div data-roster-staff><ul class="ap-people ap-people-all">${rows.join('') || '<li class="muted">No staff in your view.</li>'}</ul></div>`;
}

export function staffPage(templeName: string, institution: string, view: View | { unavailable: true },counters:Counters=[], people: People = {}): Panel {
  if ('unavailable' in view) return panel({ id: 'page-title', title: 'Staff and roster', subtitle: templeName, close: '/temple',
    body: '<p class="note" data-roster-unavailable>Staff changes are not available in this environment (no roster store).</p>' });
  const dir = directory(people);
  for (const r of view.recruits ?? []) if (!dir.has(r.person)) dir.set(r.person, { name: r.name, ...(r.phone ? { phone: r.phone } : {}) });
  const viewerRole = view.caps.add || (view.caps.propose && !view.caps.vendor) ? 'access-administrator' : view.caps.approve ? 'executive-officer' : view.caps.confirm ? 'access-administrator' : '';
  const open = ['proposed', 'confirmed', 'exception', 'ministry'];
  const cardFor = (r: View['requests'][number]) => requestCard(r, people, dir, view.recruits?.find(x => x.accountId === r.subjectAccountId)?.name ?? nameOf(dir, r.subject),
    dir.get(r.subject)?.phone, requestActions(view, r, people), view.self.person);
  const mine = view.requests.filter(r => open.includes(r.state) && requestActions(view, r, people));
  const moving = view.requests.filter(r => open.includes(r.state) && !mine.includes(r));
  const closed = view.requests.filter(r => !open.includes(r.state));
  const requests = `<div data-roster-requests class="ap-requests">` +
    (mine.length ? `<p class="ap-intro"><b>Needs you (${mine.length}).</b> ${viewerRole === 'executive-officer' ? 'Check the person, the role and the dates, then decide.' : 'Check the person and the role. Confirm sends it to the Executive Officer.'}</p>${mine.map(cardFor).join('')}` : '') +
    (moving.length ? `<p class="ap-intro"><b>On the way (${moving.length}).</b> Each card names who has it now.</p>${moving.map(cardFor).join('')}` : '') +
    (!mine.length && !moving.length ? '<p class="empty">Nothing is waiting. New requests appear here with the person who has them.</p>' : '') +
    (closed.length ? `<details class="ap-more ap-closed"><summary>Finished requests (${closed.length})</summary>${closed.map(cardFor).join('')}</details>` : '') + '</div>';
  const add = view.caps.add ? `<h3 id="add-staff">Add a person</h3>${addIntro}${addForm()}` : '';
  const propose = view.caps.propose ? `<h3 id="added-people">Choose a role</h3><p class="ap-intro">Step 2. Pick the person and their job. Then ${escapeHtml(people['executive-officer']?.[0]?.name ?? 'the Executive Officer')} approves it.</p>` +
    recruitCards(view) +
    (needsCounterNote(view, counters)) +
    `<div id="propose-assignment">${proposeForm(view,counters,people)}</div>` +
    (view.caps.add ? `<details class="ap-more"><summary>Everyone added at this temple (${view.recruits?.length ?? 0})</summary>${recruitsTable(view)}</details>` : '') : '';
  const requestsHead = `<h3 id="roster-requests">${mine.length ? 'Needs your decision' : 'Requests'}</h3>`;
  const sections = viewerRole === 'access-administrator' && !mine.length ? [add, propose, requestsHead + requests] : [requestsHead + requests, add, propose];
  return panel({ id: 'page-title', title: 'Staff and roster', subtitle: templeName, close: '/temple',
    body: stopsStrip(people, viewerRole) + sections.join('') +
      `<h3 id="staff-list">People at this temple</h3><p class="ap-intro">${view.caps.read ? 'Everyone with a role here, one line per person.' : 'The people in your view.'} Open a person to see each role${view.caps.offboard || view.caps.endSessions ? ', end a session or end a role' : ''}.</p>${peopleList(view, institution, dir)}` +
      moduleApproversSection(view, dir) +
      `<details class="ap-more ap-delegate"><summary>Away? Hand your duties to someone for a while</summary>${delegateForm(view)}</details>` + helpLine(people, viewerRole) });
}
// Cashiers and other counter roles need a registered counter; say so before the form, not after submit.
function needsCounterNote(view: View, counters: Counters) {
  if (view.caps.vendor || counters.length) return '';
  return '<p class="note ap-counter-note" data-no-counters>No counter is registered at this temple yet, so a cashier cannot be given a role. Ask the E-ticket administrator to register the counter first; every other role works now.</p>';
}
