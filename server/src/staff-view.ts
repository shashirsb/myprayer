// Staff and roster page (temple workspace). Renders the scoped view from access.rosterView and posts to the existing roster and
// lifecycle endpoints; every rule (scope, separation of duties, authority instruments, idempotency, session ending) stays in access.ts.
// Each propose form carries a request key minted for this page load, so a retried submission returns the same request.
import { randomBytes } from 'node:crypto';
import { escapeHtml, Panel, drawer as panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import { byKind, counterChecks } from './verification-rules.ts';
import { allRoles, isAuthorityPermission, isMinistryRole, isPrivilegedPermission, needsCase, needsStation, needsWorkOrder, roleTemplate } from './roles.ts';
import { roleLabel } from './module-milestones.ts';
import { orderFieldset } from './authority-order.ts';

type Recruit = { accountId: string; person: string; name: string; workPhone?: string; enrolled?: boolean; contractor?: { firm: string; duties: string[] }; addedBy?: string; addedAt?: Date; roles: string[] };
type View = {
  caps: { read: boolean; propose: boolean; vendor: boolean; confirm: boolean; approve: boolean; endSessions: boolean; offboard: boolean; add?: boolean };
  recruits?: Recruit[];
  requests: { id: string; state: string; subjectAccountId: string; subject: string; role: string; permissions: string[]; station?: string; validUntil: Date;
    ministryReview?:boolean; eoApprovedBy?:string; correction?:string; returnedBy?:string; proposedBy: string; firstHire?: boolean; verificationSkipped?: string; confirmedBy?: string; approvedBy?: string; rejectedBy?: string; exceptionOwner?: string; createdAt: Date; contract?: { rosterRef: string; duties: string[]; endsOn: Date } }[];
  staff: { accountId: string; person: string; assignmentId: string; role: string; station?: string; validUntil?: Date; self: boolean; delegatedBy?: string; contract?: { vendor: string; rosterRef: string; endsOn: Date } }[];
  delegable: string[]; maxDelegationDays?: number;
  self: { eoFinal?:boolean; accountId: string; person: string; assignmentId: string; delegated: boolean; validUntil?: Date };
};
export const staffUrl = '/temple/staff';
// Counter and gate roles offered in the propose form (the roster this page manages). Vendors may only propose non-privileged roles.
const baseRoles = ['cashier', 'print-operator', 'gate-verifier', 'ticketing-supervisor', 'accountant'];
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
const templeRoles = () => allRoles().filter(r => !isMinistryRole(r) && r !== 'executive-officer');

type Counters = {id:string;name:string}[];
const ministryCheck = '<label class="check"><input type="checkbox" name="ministryReview" value="yes"> Require Ministry approval after the Executive Officer</label>' +
  '<p class="hint">Leave unchecked for EO approval only. Once requested, district approval is mandatory.</p>';
function addForm() {
  return `<form data-drawer-form data-form="staff-add" action="/v1/staff/accounts" method="post">` +
    `<label>Full name <input name="name" required minlength="3" maxlength="80" autocomplete="off"></label>` +
    `<label>Sign-in name <input name="login" required pattern="[a-z0-9][a-z0-9._-]{2,59}" maxlength="60" autocomplete="off" spellcheck="false" aria-describedby="staff-login-help"></label>` +
    `<p class="hint" id="staff-login-help">Lowercase letters, numbers, dot, dash or underscore, for example <code>ravi.kumar</code>.</p>` +
    `<fieldset><legend>This person is</legend><label class="check"><input type="radio" name="kind" value="staff" checked> Temple staff</label>` +
    `<label class="check"><input type="radio" name="kind" value="contractor"> A contractor's worker (no approvals, money or staff powers)</label></fieldset>` +
    `<fieldset data-contractor-fields><legend>Contractor details (only for a contractor's worker)</legend>` +
    `<label>Contractor firm <input name="contractor.firm" maxlength="80" autocomplete="off"></label>` +
    contractorDuties.map(d => `<label class="check"><input type="checkbox" name="contractor.duties[]" value="${escapeHtml(d)}"> ${escapeHtml(d)}</label>`).join('') + `</fieldset>` +
    `<label>Work phone (optional) <input name="workPhone" type="tel" inputmode="tel" maxlength="24" autocomplete="off" pattern="[+0-9 ()-]{8,24}" aria-describedby="staff-phone-help"></label>` +
    `<p class="hint" id="staff-phone-help">Colleagues see this number when they need this person, for example +91 98450 12345. It is not used for sign-in.</p>` +
    `<label>Temporary password <input type="password" name="password" required minlength="15" maxlength="256" autocomplete="new-password" aria-describedby="staff-password-help"></label>` +
    `<p class="hint" id="staff-password-help">Use at least 15 characters. Share the password privately.</p>` +
    `<label>Photo enrollment reference (optional) <input name="enrollment" pattern="[A-Za-z0-9_-]{6,120}" maxlength="120" autocomplete="off" spellcheck="false" aria-describedby="staff-enrollment-help"></label>` +
    `<p class="hint" id="staff-enrollment-help">Required for photo sign-in. You can record it later in People added.</p>` +
    `<p class="consequence">Sign-in requires an approved role.</p>` +
    `<button type="submit">Create account</button><p role="alert" data-form-error></p></form>`;
}

function recruitsTable(view: View) {
  const enrol = (r: Recruit) => `<form class="inline-form" data-drawer-form data-form="staff-enrollment" action="/v1/staff/enrollment" method="post">${hidden('account', r.accountId)}` +
    `<label>Photo enrollment reference for ${escapeHtml(r.name)} <input name="enrollment" required pattern="[A-Za-z0-9_-]{6,120}" maxlength="120" autocomplete="off" spellcheck="false"></label>` +
    `<button type="submit">Record enrollment</button><p role="alert" data-form-error></p></form>`;
  const phone = (r: Recruit) => `<details><summary>${r.workPhone ? escapeHtml(r.workPhone) : 'Add work phone'}</summary>` +
    `<form class="inline-form" data-drawer-form data-form="staff-work-phone" action="/v1/staff/work-phone" method="post">${hidden('account', r.accountId)}` +
    `<label><span class="sr-only">Work phone for ${escapeHtml(r.name)}</span><input name="workPhone" type="tel" inputmode="tel" maxlength="24" value="${escapeHtml(r.workPhone ?? '')}" placeholder="+91 98450 12345" autocomplete="off"></label>` +
    `<button type="submit">Save</button><p role="alert" data-form-error></p></form></details>`;
  return table({ caption: 'People added at this temple', attrs: 'data-recruits', head: ['Name', 'Sign-in name', 'Work phone', 'Type', 'Photo enrollment', 'Roles now', 'Next step'],
    rows: (view.recruits ?? []).map(r => [escapeHtml(r.name), `<code>${escapeHtml(r.person)}</code>`, phone(r),
      r.contractor ? chip('Contractor', 'warn') + `<br><span class="muted">${escapeHtml(r.contractor.firm)} · ${escapeHtml(r.contractor.duties.join(', '))}</span>` : chip('Staff', 'neutral'),
      r.enrolled ? chip('Enrolled', 'ok') : '<details><summary>Record photo enrollment</summary>' + enrol(r) + '</details>',
      r.roles.length ? escapeHtml(r.roles.map(roleLabel).join(', ')) : '<span class="muted">No role yet</span>',
      view.requests.some(q => q.subject === r.person && ['proposed', 'confirmed', 'exception','ministry'].includes(q.state)) ? '<a href="#roster-requests">Track approval</a>'
        : `<a href="#propose-assignment" data-propose-for="${escapeHtml(r.accountId)}">${r.roles.length ? 'Propose another role' : 'Propose a role'}</a>`]),
    empty: 'Nobody added yet. Use Add a staff member above.' });
}

function proposeForm(view: View,counters:Counters) {
  const counterRoles = view.caps.vendor ? baseRoles : [...templeRoles().filter(r => r !== 'workflow-verifier'), ...(view.self.eoFinal ? ['workflow-verifier'] : [])];
  const accounts = [...new Map([...view.staff.filter(s => !s.self).map(s => [s.accountId, s.person] as [string, string]),
    ...(view.recruits ?? []).map(r => [r.accountId, r.name + (r.contractor ? ' (contractor)' : '') + (r.roles.length ? '' : ' · no role yet')] as [string, string])]).entries()];
  const permissions = [...new Set(counterRoles.flatMap(r => [...roleTemplate(r,view.self.eoFinal)]))].sort();
  const cashier = new Set(roleTemplate('cashier'));
  const defaultEnd = new Date(Date.now() + 180 * 86400_000).toISOString().slice(0, 10);
  const fields = hidden('key',key()) +
    `<label>Staff account <input name="account" required maxlength="160" list="staff-accounts" autocomplete="off" spellcheck="false"></label>` +
    `<datalist id="staff-accounts">${accounts.map(([id, person]) => `<option value="${escapeHtml(id)}">${escapeHtml(person)}</option>`).join('')}</datalist>` +
    `<label>Role <select name="role">${counterRoles.map(r => `<option value="${r}"${roleTemplate(r,view.self.eoFinal).some(needsStation) ? ' data-needs-station' : ''}${r === 'cashier' ? ' selected' : ''}${[...roleTemplate(r,view.self.eoFinal)].some(isPrivilegedPermission) ? ' data-privileged' : ''}${needsWorkOrder(r) ? ' data-needs-ref="work"' : [...roleTemplate(r,view.self.eoFinal)].some(needsCase) ? ' data-needs-ref="case"' : ''}>${r === 'workflow-verifier' ? roleName(r) : escapeHtml(roleLabel(r))}</option>`).join('')}</select></label>` +
    (counterRoles.includes('workflow-verifier') ? '<p class="note" data-role-note="workflow-verifier" hidden>Choose the workflows this person can check and leave the station blank. Repeat for each verifier. If the maker of a request also holds this duty, their own requests skip verification and go straight to an independent approver.</p>' : '') +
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
    ministryCheck +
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

function requestActions(view: View, r: View['requests'][number]) {
  const out: string[] = [];
  if ([r.subject,r.proposedBy,r.confirmedBy].includes(view.self.person)) return '';
  if (view.caps.confirm && r.state === 'proposed' && r.proposedBy !== view.self.person) out.push(form('roster-confirm', '/v1/roster/confirm', hidden('request', r.id), 'Confirm'));
  if (view.caps.approve && (r.state === 'confirmed' || r.state === 'exception') && r.confirmedBy !== view.self.person && r.proposedBy !== view.self.person)
    out.push(form('roster-approve', '/v1/roster/approve', hidden('request', r.id) + (r.ministryReview ? '' : ministryCheck + roleOrderFields(r.role,r.permissions)), r.ministryReview ? 'Approve and send to Ministry' : 'Approve'),
      form('roster-return','/v1/roster/return',hidden('request',r.id)+'<label>What needs correcting?<input required name="correction" maxlength="300"></label>','Return for correction'));
  if ((view.caps.confirm && r.state === 'proposed') || (view.caps.approve && (r.state === 'confirmed' || r.state === 'exception')))
    out.push(form('roster-reject', '/v1/roster/reject', hidden('request', r.id), 'Reject'));
  if (view.caps.confirm && r.state === 'exception') out.push(form('roster-reroute', '/v1/roster/reroute', hidden('request', r.id), 'Re-route'));
  return out.join('');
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

function delegateForm(view: View) {
  if (view.self.delegated) return '<p class="note">You are acting under a delegation, which cannot be delegated again.</p>';
  const accounts = [...new Map(view.staff.filter(s => !s.self).map(s => [s.accountId, s.person])).entries()];
  const max = new Date(Date.now() + (view.maxDelegationDays ?? 30) * 86400_000).toISOString().slice(0, 10);
  return `<form data-drawer-form data-form="delegate" action="/v1/lifecycle/delegate" method="post">` +
    `<label>Acting for you <select name="account" required>${accounts.map(([id, person]) => `<option value="${escapeHtml(id)}">${escapeHtml(person)}</option>`).join('')}</select></label>` +
    `<fieldset><legend>Permissions to delegate</legend>${view.delegable.map(p => `<label class="check"><input type="checkbox" name="permissions[]" value="${escapeHtml(p)}"> ${escapeHtml(p)}</label>`).join('')}</fieldset>` +
    `<label>Ends <input type="date" name="validUntil" required max="${max}"></label>` +
    `<label>Instrument (order or letter reference) <input name="instrument" required minlength="3" maxlength="120" autocomplete="off"></label>` +
    `<button type="submit">Delegate</button><p role="alert" data-form-error></p></form>`;
}

export function staffPage(templeName: string, institution: string, view: View | { unavailable: true },counters:Counters=[]): Panel {
  if ('unavailable' in view) return panel({ id: 'page-title', title: 'Staff and roster', subtitle: templeName, close: '/temple',
    body: '<p class="note" data-roster-unavailable>Staff changes are not available in this environment (no roster store).</p>' });
  const scope = view.caps.read ? 'All staff assignments at this temple.' : view.caps.vendor ? 'Workers on your own contract.' : view.caps.endSessions ? 'Counter and gate staff (station assignments) at this temple.' : 'Requests awaiting your decision.';
  const requests = table({
    caption: 'Roster requests', attrs: 'data-roster-requests',
    head: ['Requested', 'Person', 'Role and station', 'Ends', 'State', 'Decision'],
    rows: view.requests.map(r => [escapeHtml(day(r.createdAt)), escapeHtml(view.recruits?.find(x=>x.accountId===r.subjectAccountId)?.name ?? r.subject) + '<br><small>'+escapeHtml(r.subject)+'</small>',
      `${escapeHtml(roleLabel(r.role))}<details><summary>${r.permissions.length} permissions</summary>${r.permissions.map(escapeHtml).join(', ')}</details>${r.station ? ` <span class="muted">${escapeHtml(r.station)}</span>` : ''}${r.contract ? `<br><span class="muted">contract ${escapeHtml(r.contract.rosterRef)}</span>` : ''}`,
      escapeHtml(day(r.validUntil)),
      `<span data-staff-person="${escapeHtml(r.subject)}" ${r.state==='approved' && r.eoApprovedBy?'data-ministry-approved ':''}data-request-state="${escapeHtml(r.state)}" data-request="${escapeHtml(r.id)}">${chip(({proposed:'Awaiting verification',confirmed:'Awaiting Executive Officer',exception:'Executive Officer required',ministry:'Awaiting Ministry · Deputy Commissioner',returned:'Returned for correction'} as Record<string,string>)[r.state] ?? r.state, stateTone[r.state] ?? 'warn')}</span><br><span class="muted">by ${escapeHtml(r.proposedBy)}` +
        `${r.confirmedBy ? ', confirmed ' + escapeHtml(r.confirmedBy) : ''}${r.approvedBy ? ', approved ' + escapeHtml(r.approvedBy) : ''}${r.rejectedBy ? ', rejected ' + escapeHtml(r.rejectedBy) : ''}` +
        `${r.eoApprovedBy ? '<br>Executive Officer approved · '+escapeHtml(r.eoApprovedBy) : r.ministryReview ? '<br>Ministry review required after EO approval' : ''}` +
        `${r.correction ? '<br>'+escapeHtml(r.returnedBy ?? '')+' · '+escapeHtml(r.correction)+' · Propose a corrected assignment for this account.' : ''}</span>` +
        (r.verificationSkipped ? '<br><span class="chip chip-neutral" data-verification-skipped title="The maker also holds the verifier duty, so the request went straight to the approver.">Combined duties · verification skipped</span>' : ''),
      requestActions(view, r)]),
    empty: 'No roster requests.',
  });
  const staff = table({
    caption: 'Staff assignments', attrs: 'data-roster-staff',
    head: ['Person', 'Role', 'Counter or gate', 'Ends', 'Actions'],
    rows: view.staff.map(s => [escapeHtml(s.person), `${escapeHtml(s.role)}${s.delegatedBy ? ` <span class="muted">acting for ${escapeHtml(s.delegatedBy)}</span>` : ''}` +
      `${s.contract ? `<br><span class="muted">${escapeHtml(s.contract.vendor)} · ${escapeHtml(s.contract.rosterRef)}</span>` : ''}`,
      escapeHtml(s.station ?? '—'), escapeHtml(day(s.validUntil)), `<div data-staff-actions="${escapeHtml(s.assignmentId)}">${staffActions(view, s, institution)}</div>`]),
    empty: 'No staff in your view.',
  });
  return panel({ id: 'page-title', title: 'Staff and roster', subtitle: templeName, close: '/temple',
    body: `<p class="note">${escapeHtml(scope)} Every role needs Executive Officer approval. District review follows only when requested.</p>` +
      (view.caps.add ? `<h3 id="add-staff">Add a staff member</h3><p class="note">Create the account first. Choose a role and counter later in People added.</p>${addForm()}<h3 id="added-people">People added</h3>${recruitsTable(view)}` : '') +
      (view.caps.propose ? `<h3 id="propose-assignment">Propose an assignment</h3>${proposeForm(view,counters)}` : '') +
      `<h3 id="roster-requests">Roster requests</h3>${requests}<h3 id="staff-list">Staff</h3>${staff}` +
      `<h3>Delegate your assignment</h3>${delegateForm(view)}` });
}
