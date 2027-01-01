import { replacedByAdministrator } from './module-administrators.ts';
// Users & Roles (redesign UR-3, Shashi 2026-12-18). One list of everyone who can sign in at the temple, a "What do you want to do?" box,
// a page per person to tick or untick roles (your own included), and one page to add a person with their roles in one send.
// Every rule stays in access.ts: adding a role goes to the Executive Officer (UR-1, also when you change your own roles); what the EO
// does takes effect at once (UR-2); removing a role or a person takes effect at once.
import { randomBytes } from 'node:crypto';
import type { makeAccess } from './access.ts';
import { drawer, escapeHtml as e } from './drawer.ts';
import { chip } from './layout.ts';
import { roleLabel } from './module-milestones.ts';
import { moduleAdministrators } from './module-administrators.ts';
import { assignableRoles, isMinistryRole, isPrivilegedPermission, needsCase, needsStation, needsWorkOrder, roleTemplate } from './roles.ts';
import { roleOrderFields } from './staff-view.ts';
import type { People } from './eticket-path.ts';

type Access = ReturnType<typeof makeAccess>;
export type Users = Awaited<ReturnType<Access['usersAndRoles']>>;
type User = Users[number];
type Roster = Awaited<ReturnType<Access['rosterView']>>;
type Request = Roster['requests'][number];
export type Counters = { id: string; name: string }[];
export type UsersContext = { temple: string; users: Users; roster?: Roster; people?: People; counters?: Counters; activeAssignment?: string;
  approver?: string; approverPhone?: string };

export const usersUrl = '/temple/users';
const day = (d?: Date) => d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }) : '';
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase();
const pretty = (phone: string) => phone.replace(/^(?:\+91)?(\d{5})(\d{5})$/, '$1 $2');
const key = () => 'usr-' + randomBytes(12).toString('base64url');
const waiting = new Set(['proposed', 'confirmed', 'exception', 'ministry']);
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${e(value)}">`;
const defaultEnd = () => new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);

// The roles a temple can give, in three plain groups. Retired roles, Ministry roles and the EO's own seat are never offered.
export function roleGroups(eoFinal = false) {
  const all = assignableRoles().filter(r => !isMinistryRole(r) && r !== 'executive-officer' && (r !== 'workflow-verifier' || eoFinal));
  const admins = all.filter(r => Object.hasOwn(moduleAdministrators, r) && r !== 'staff-administrator')
    .sort((a, b) => roleLabel(a).localeCompare(roleLabel(b)));
  const running: string[] = all.filter(r => ['staff-administrator', 'appointed-administrator', 'workflow-verifier'].includes(r));
  const workers = all.filter(r => !admins.includes(r) && !running.includes(r)).sort((a, b) => roleLabel(a).localeCompare(roleLabel(b)));
  return [
    { id: 'running', title: 'Running the temple', hint: 'Adds people, gives roles, staff and budgets', roles: running },
    { id: 'admins', title: 'Module administrators', hint: 'Sets up and runs one module', roles: admins },
    { id: 'workers', title: 'Workers', hint: 'Does the daily work', roles: workers },
  ];
}
const roleHint = (role: string) => role === 'staff-administrator' ? 'Adds people, gives and removes roles, runs Staff & Budgets'
  : Object.hasOwn(moduleAdministrators, role) ? 'Sets up and runs this module' : '';

type Status = { kind: 'active' | 'waiting' | 'removed' | 'new'; text: string; tone: 'ok' | 'warn' | 'neutral' | 'danger' };
function statusOf(u: User, pending: Request[]): Status {
  const active = u.roles.filter(r => r.status === 'Active');
  if (!u.enabled) return { kind: 'removed', text: 'Cannot sign in', tone: 'danger' };
  if (u.suspended) return { kind: 'removed', text: u.suspended.removalRequested ? 'Suspended, removal asked' : 'Suspended', tone: 'danger' };
  if (pending.length) {
    // A proposal from a vendor sponsor is first checked by a confirmer (roster.confirm) and only then decided by the EO (Phase 10 red team: the status used to say "Waiting for the EO" for both stages).
    const stage = pending.some(r => r.state === 'proposed' || r.state === 'exception') ? 'Waiting for confirmation, then the EO' : 'Waiting for the EO';
    return { kind: 'waiting', text: pending.length === 1 ? stage + ': ' + roleLabel(pending[0].role) : `${stage}: ${pending.length} roles`, tone: 'warn' };
  }
  if (active.length) return { kind: 'active', text: 'Active', tone: 'ok' };
  if (u.roles.length) return { kind: 'removed', text: 'No active role', tone: 'neutral' };
  return { kind: 'new', text: 'No role yet', tone: 'neutral' };
}
const pendingFor = (ctx: UsersContext, u: User) => (ctx.roster?.requests ?? []).filter(r => r.subjectAccountId === u.accountId && waiting.has(r.state));
const nameOf = (ctx: UsersContext, person?: string) => ctx.users.find(u => u.person === person)?.name ?? person ?? '';
const phoneOf = (ctx: UsersContext, u: User) => {
  if (u.phone) return u.phone;
  for (const list of Object.values(ctx.people ?? {})) for (const p of list) if (p.phone && (p.login === u.person || p.login === u.login)) return p.phone;
  return undefined;
};
const can = (ctx: UsersContext) => {
  const c = ctx.roster?.caps;
  return { manage: !!c && !!c.propose && !c.vendor, add: !!c?.add && !c.vendor, remove: !!c?.offboard, approve: !!c?.approve, photos: !!c?.photos && !c.vendor };
};

// Staff photo (PH-1, Shashi 2026-12-19): used only for the cashier face check before printing. The Staff administrator (anyone who can add
// people, the EO included) adds it on Add a person or on the person's page, and replaces it with a reason. Never your own.
const needsPhoto = (u: User) => u.roles.some(r => r.status === 'Active' && r.role === 'cashier');
const photoHint = 'Needed before this person can print tickets as a cashier. One clear, front-facing face, good light, no cap or dark glasses. JPG or PNG, up to 5 MB.';
const picker = (label: string) => `<label class="button ur-photo-pick">${label}<input type="file" accept="image/jpeg,image/png" capture="user" class="sr-only"></label>`;
function photoChip(ctx: UsersContext, u: User) {
  if (u.photo) return chip('✓ Added' + (u.photoAt ? ' ' + day(u.photoAt) : ''), 'ok');
  return needsPhoto(u) ? chip('Needed to print', 'danger') : chip('Not added', 'neutral');
}
function photoSection(ctx: UsersContext, u: User) {
  const { photos } = can(ctx);
  const added = u.photo ? `<p class="ur-photo-state">${chip('✓ Added' + (u.photoAt ? ' ' + day(u.photoAt) : '') + (u.photoBy ? ' by ' + nameOf(ctx, u.photoBy) : ''), 'ok')}</p>` : '';
  const frame = `<div class="ur-photo-frame" data-photo-frame${u.photo ? ' data-has' : ''}>${u.photo ? e(initials(u.name)) + '<small>Photo on file</small>' : 'No photo yet'}</div>`;
  let act = '';
  if (u.self) act = `<p class="muted">You cannot add or replace your own photo. Ask ${whoApproves(ctx)}.</p>`;
  else if (!photos) act = `<p class="muted">${u.photo ? '' : 'Ask the Staff administrator to add this person\'s photo.'}</p>`;
  else if (!u.photo) act = `<p class="ur-photo-hint">${photoHint}</p>${picker('Choose photo')} <button type="button" data-photo-save disabled>Save photo</button>`;
  else act = `<details class="ur-photo-replace"><summary>Replace photo</summary><p class="ur-photo-hint">The old photo stops working at once and this change is kept in the history.</p>` +
      `<label>Why are you replacing it?<input name="photoReason" maxlength="250" placeholder="For example: new photo, old one blurred" autocomplete="off"></label>${picker('Choose new photo')} <button type="button" data-photo-save disabled>Save new photo</button></details>`;
  return `<section class="ur-side ur-photo" data-staff-photo data-account="${e(u.accountId)}"${u.photo ? ' data-has-photo' : ''}><h3>Staff photo</h3><div class="ur-photo-row">${frame}<div>` +
    `${added}<p class="muted">Used only to check the cashier's face before printing tickets.</p>${act}<p role="status" data-photo-status></p></div></div></section>`;
}

// "What do you want to do?": the four jobs the access administrator asked to be told how to do.
function howTo(ctx: UsersContext) {
  const eo = can(ctx).approve;
  const steps = [
    ['Create a new user', `Press <b>Add a person</b>. Type the name and mobile, tick their roles and send. ${eo ? 'You are the EO, so they can sign in at once.' : 'They can sign in once the EO approves.'}`],
    ['Add or remove a role', `Press <b>Change roles</b> on the person. Tick or untick roles and press Save. ${eo ? 'Your changes work at once.' : 'New roles wait for the EO; removed roles stop at once.'}`],
    ['Change your own roles', eo ? 'Your Executive Officer role is set by the Ministry. You can still add or remove other people\'s roles.' : 'Press <b>Change my roles</b> on your own row. It works the same way; anything you add for yourself goes to the EO.'],
    ['Remove a person', 'Press <b>Change roles</b>, then <b>Remove this person</b>. They are signed out at once. Their history is kept.'],
  ];
  return `<details class="ur-help" open data-users-help><summary>What do you want to do?</summary><ol class="ur-steps">${steps.map(([t, d]) =>
    `<li><b>${t}</b><span>${d}</span></li>`).join('')}</ol></details>`;
}

// EO approvals: everything waiting for this EO, as cards with Approve and Send back.
function approvals(ctx: UsersContext) {
  if (!can(ctx).approve || !ctx.roster) return '';
  const me = ctx.roster.self.person;
  const open = ctx.roster.requests.filter(r => (r.state === 'confirmed' || r.state === 'exception') && r.proposedBy !== me && r.subject !== me);
  if (!open.length) return '';
  const cards = open.map(r => {
    const subject = ctx.users.find(u => u.accountId === r.subjectAccountId);
    const own = r.subject === r.proposedBy;
    const isNew = subject && !subject.roles.length;
    const kind = own ? 'Changing their own roles' : isNew ? 'New person' : 'New role';
    const title = own ? `${nameOf(ctx, r.subject)} wants to add ${roleLabel(r.role)} to their own roles`
      : `${subject?.name ?? r.subject} as ${roleLabel(r.role)}${r.station ? ' at ' + r.station : ''}`;
    const held = subject?.roles.filter(x => x.status === 'Active').map(x => roleLabel(x.role)) ?? [];
    return `<article class="ur-card${own ? ' ur-card-own' : ''}" data-user-request="${e(r.id)}"><p class="ur-eyebrow">${kind}</p><h3>${e(title)}</h3>` +
      `<p class="ur-meta">Asked by ${e(nameOf(ctx, r.proposedBy))} on ${day(r.createdAt)}. Until ${day(r.validUntil)}.${held.length ? ' Already: ' + e(held.join(', ')) + '.' : ''}</p>` +
      `<form class="ur-inline" data-drawer-form data-form="user-approve" action="/v1/roster/approve" method="post">${hidden('request', r.id)}${roleOrderFields(r.role, r.permissions)}` +
      `<button type="submit" class="ur-approve">Approve</button><p role="alert" data-form-error></p></form>` +
      `<details class="ur-return"><summary>Send back with a note</summary><form data-drawer-form data-form="user-return" action="/v1/roster/return" method="post">${hidden('request', r.id)}` +
      `<label>Note for ${e(nameOf(ctx, r.proposedBy))}<input name="correction" required maxlength="300" autocomplete="off"></label><button type="submit">Send back</button><p role="alert" data-form-error></p></form></details></article>`;
  });
  return `<section class="ur-approvals" aria-labelledby="ur-waiting"><h2 id="ur-waiting">Waiting for you (${open.length})</h2><div class="ur-cards">${cards.join('')}</div>` +
    `<p class="ur-note">When you change users yourself, it works at once: you are the final approver. Removing a role also works at once. Your own Executive Officer role is set by the Ministry.</p></section>`;
}

const filters = [['all', 'All'], ['active', 'Active'], ['waiting', 'Waiting'], ['removed', 'Removed']] as const;
export function usersPage(ctx: UsersContext, show = 'all', query = '') {
  const { manage, add } = can(ctx);
  const rows = ctx.users.map(u => ({ u, status: statusOf(u, pendingFor(ctx, u)) }));
  const kindOf = (s: Status) => s.kind === 'new' ? 'waiting' : s.kind;
  const q = query.trim().toLowerCase();
  const shown = rows.filter(({ u, status }) => (show === 'all' || kindOf(status) === show) &&
    (!q || [u.name, u.person, u.login, phoneOf(ctx, u), ...u.roles.flatMap(r => [r.role, roleLabel(r.role), r.station])].some(s => s?.toLowerCase().includes(q))));
  const count = (k: string) => k === 'all' ? rows.length : rows.filter(r => kindOf(r.status) === k).length;
  const link = (k: string) => usersUrl + '?' + new URLSearchParams({ ...(k !== 'all' ? { show: k } : {}), ...(q ? { q: query } : {}) }).toString();
  const find = `<form class="ur-find" method="get" action="${usersUrl}">${show !== 'all' ? hidden('show', show) : ''}<label>Find a person<input type="search" name="q" placeholder="Name, phone or role" value="${e(query)}"></label><button type="submit">Find</button></form>` +
    `<nav class="ur-filters" aria-label="Show">${filters.map(([k, label]) => `<a href="${e(link(k))}"${show === k ? ' aria-current="true"' : ''}>${label} (${count(k)})</a>`).join('')}</nav>`;
  const waitingCount = rows.filter(r => r.status.kind === 'waiting').length;
  const body = shown.map(({ u, status }) => {
    const phone = phoneOf(ctx, u);
    const activeRoles = u.roles.filter(r => r.status === 'Active');
    const replaced = (role: string) => !!replacedByAdministrator[role] && activeRoles.some(x => x.role === replacedByAdministrator[role]);
    const active = [...new Set(activeRoles.filter(r => !replaced(r.role)).map(r => roleLabel(r.role) + (r.station ? ' · ' + r.station : '')))];
    const action = manage ? (u.self ? 'Change my roles' : 'Change roles') : 'View';
    const eoRow = u.roles.some(r => r.role === 'executive-officer' && r.status === 'Active');
    return `<tr data-user="${e(u.accountId)}"><td><div class="ur-person"><span class="person-avatar" aria-hidden="true">${e(initials(u.name))}</span><div><b>${e(u.name)}${u.self ? ' (you)' : ''}</b>` +
      `${phone ? `<a href="tel:+91${e(phone.replace(/^\+91/, ''))}">${e(pretty(phone))}</a>` : ''}${u.contractor ? `<small>Contractor · ${e(u.contractor)}</small>` : ''}</div></div></td>` +
      `<td>${e(active.join(' · ') || 'No role yet')}</td><td>${chip(status.text, status.tone)}</td><td data-photo-cell>${photoChip(ctx, u)}</td>` +
      `<td class="ur-act">${!u.photo && !u.self && can(ctx).photos && needsPhoto(u) ? `<a class="button" href="${usersUrl}/${encodeURIComponent(u.accountId)}#photo">Add photo</a>` : `<a class="button btn-secondary" href="${usersUrl}/${encodeURIComponent(u.accountId)}">${eoRow && manage ? 'View' : action}</a>`}</td></tr>`;
  });
  const table = `<div class="ur-table-wrap"><table class="ur-table" data-users-roles aria-label="Temple users and roles"><thead><tr><th scope="col">Person</th><th scope="col">Roles</th><th scope="col">Status</th><th scope="col">Photo</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>` +
    `<tbody>${body.join('') || `<tr><td colspan="5" class="muted">${rows.length ? 'Nobody matches. Choose All or clear the search.' : 'Nobody has been added at this temple yet.'}</td></tr>`}</tbody></table></div>` +
    (q || show !== 'all' ? `<p class="muted" role="status">${shown.length} of ${rows.length} users shown</p>` : '');
  const summary = `${rows.length} people${waitingCount ? ` · ${waitingCount} waiting for the EO` : ''}.`;
  return drawer({ id: 'page-title', title: 'Users & Roles', subtitle: ctx.temple, close: '/temple',
    actions: add ? `<a class="button" href="${usersUrl}/new" data-add-person>+ Add a person</a>` : '',
    body: `<p class="task-start">Everyone who can sign in, and what each person can do. ${summary}</p>` + (manage ? howTo(ctx) : '') + approvals(ctx) + find + table +
      (manage ? `<p class="ur-more"><a href="/temple/staff">Acting arrangements, module approvers and older requests</a></p>` : '') });
}

// Role checkboxes. `held`: active roles (checked). `pending`: roles waiting for the EO (checked, locked). `locked`: roles that cannot be
// unticked here (the one you are signed in with). Station and work/case reference fields sit under the role that needs them.
function roleFields(ctx: UsersContext, o: { held?: Map<string, string>; pending?: Set<string>; unconfirmed?: Set<string>; locked?: Set<string>; contractor?: boolean } = {}) {
  const eoFinal = !!ctx.roster?.self.eoFinal;
  const counters = ctx.counters ?? [];
  // Roles a person holds that are no longer offered (retired, or replaced by an administrator role) are still listed, so they can be kept or
  // removed; they cannot be given to anyone new.
  const groups = roleGroups(eoFinal);
  const offered = new Set(groups.flatMap(g => g.roles));
  // An old role whose administrator role the person also holds is not shown (MA-1): saving keeps it as it is (hidden field), and it ends
  // when an administrator ends it.
  const replaced = (r: string) => !!replacedByAdministrator[r] && !!o.held?.has(replacedByAdministrator[r]);
  const older = [...(o.held?.keys() ?? [])].filter(r => !offered.has(r) && r !== 'executive-officer' && !replaced(r));
  const kept = [...(o.held?.keys() ?? [])].filter(r => !offered.has(r) && replaced(r)).map(r => hidden('roles[]', r)).join('');
  if (older.length) groups.unshift({ id: 'held', title: 'Roles they hold now', hint: 'No longer given to new people', roles: older });
  return kept + groups.filter(g => g.roles.length).map(g => {
    const items = g.roles.map(r => {
      const perms = [...roleTemplate(r, eoFinal, !!ctx.roster?.self.singleLine)];
      if (o.contractor && perms.some(isPrivilegedPermission)) return '';
      const held = o.held?.has(r), pending = o.pending?.has(r), locked = o.locked?.has(r);
      const station = perms.some(needsStation) && !held && !pending;
      const ref = !held && !pending && (needsWorkOrder(r) ? 'work' : perms.some(needsCase) && !ctx.roster?.self.singleLine ? 'case' : '');
      const tag = pending ? chip(o.unconfirmed?.has(r) ? 'Waiting for confirmation, then the EO' : 'Waiting for the EO', 'warn') : held ? chip('Has it', 'ok') : '';
      const hint = roleHint(r);
      return `<div class="ur-role${pending ? ' ur-role-pending' : ''}" data-role="${e(r)}"><label class="check"><input type="checkbox" name="roles[]" value="${e(r)}"${held || pending ? ' checked' : ''}${pending || locked ? ' disabled' : ''}>` +
        `<span><b>${e(roleLabel(r))}</b>${hint ? `<small>${e(hint)}</small>` : ''}${locked ? '<small>You are signed in with this role. Ask the EO to remove it.</small>' : ''}</span>${tag}</label>` +
        (held && locked ? hidden('roles[]', r) : '') +
        (station ? (counters.length && r === 'cashier'
          ? `<label class="ur-sub">Counter<select name="station.${e(r)}"><option value="">Choose a counter</option>${counters.map(c => `<option value="${e(c.id)}">${e(c.name === c.id ? c.id : c.name + ' · ' + c.id)}</option>`).join('')}</select></label>`
          : `<label class="ur-sub">${r === 'cashier' ? 'Counter' : 'Counter or gate'}<input name="station.${e(r)}" maxlength="120" autocomplete="off" spellcheck="false"></label>`) : '') +
        (ref ? `<label class="ur-sub">${ref === 'work' ? 'Work contract it covers, for example MC-2026-01' : 'Case or desk reference, for example GRV-DESK-2026'}<input name="ref.${e(r)}" maxlength="40" autocomplete="off" spellcheck="false"></label>` : '') + '</div>';
    }).join('');
    const open = true;
    return `<details class="ur-group" data-group="${g.id}"${open ? ' open' : ''}><summary>${e(g.title)} <small>${e(g.hint)}</small></summary><div class="ur-roles">${items}</div></details>`;
  }).join('');
}

const whoApproves = (ctx: UsersContext) => ctx.approver
  ? `${e(ctx.approver)}, Executive Officer${ctx.approverPhone ? ` · <a href="tel:+91${e(ctx.approverPhone.replace(/^\+91/, ''))}">Call ${e(pretty(ctx.approverPhone))}</a>` : ''}` : 'The Executive Officer';

export function personPage(ctx: UsersContext, accountId: string) {
  const u = ctx.users.find(x => x.accountId === accountId);
  if (!u) return null;
  const { manage, remove, approve } = can(ctx);
  const pending = pendingFor(ctx, u);
  const activeRoles = u.roles.filter(r => r.status === 'Active' && !r.delegatedBy);
  const held = new Map(activeRoles.map(r => [r.role, r.assignmentId]));
  const locked = new Set(u.self ? activeRoles.filter(r => r.assignmentId === ctx.activeAssignment).map(r => r.role) : []);
  const eoRow = activeRoles.some(r => r.role === 'executive-officer');
  const phone = phoneOf(ctx, u);
  const facts = [phone ? pretty(phone) : '', u.login ? 'sign-in name ' + u.login : '', u.addedAt ? 'added ' + day(u.addedAt) : '', u.contractor ? 'contractor · ' + u.contractor : ''].filter(Boolean);
  const head = `<div class="ur-head"><span class="person-avatar ur-avatar" aria-hidden="true">${e(initials(u.name))}</span><p class="ur-sub-head">${facts.length ? facts.map(e).join(' · ') : 'No phone or sign-in details recorded.'}</p></div>`;
  const selfNote = u.self && !approve ? `<p class="ur-banner" data-own-roles><b>You are changing your own roles.</b> That is allowed. Any role you add for yourself goes to ${whoApproves(ctx)} before it works. Roles you take off yourself stop at once.</p>` : '';
  const editable = manage && !eoRow && !(u.self && approve);
  const form = editable ? `<form class="ur-form" data-drawer-form data-form="user-roles" action="/v1/users/roles" method="post">${hidden('account', u.accountId)}${hidden('key', key())}` +
      `<p class="ur-lead">Tick a role to add it, untick to remove it. Then press Save changes.</p>${roleFields(ctx, { held, pending: new Set(pending.map(r => r.role)), unconfirmed: new Set(pending.filter(r => r.state === 'proposed' || r.state === 'exception').map(r => r.role)), locked, contractor: !!u.contractor })}` +
      `<label class="ur-date">New roles last until<input type="date" name="validUntil" required value="${defaultEnd()}"></label>` +
      `<p class="consequence">${approve ? 'Your changes work at once.' : 'Added roles go to the EO. Removed roles stop at once.'}</p><button type="submit">Save changes</button><p role="alert" data-form-error></p></form>`
    : `<ul class="ur-held">${activeRoles.filter(r => !(replacedByAdministrator[r.role] && activeRoles.some(x => x.role === replacedByAdministrator[r.role]))).map(r => `<li><b>${e(roleLabel(r.role))}</b>${r.station ? ' · ' + e(r.station) : ''} <span class="muted">until ${r.end ? day(r.end) : 'no end date'}</span></li>`).join('') || '<li class="muted">No active role.</li>'}</ul>` +
      (eoRow ? '<p class="muted">The Executive Officer\'s role is set by the Ministry.</p>' : '');
  const acting = u.roles.filter(r => r.delegatedBy && r.status === 'Active');
  const history = [...pending.map(r => `${day(r.createdAt)} · ${e(nameOf(ctx, r.proposedBy))} asked for ${e(roleLabel(r.role))}${r.correction ? ' · sent back: ' + e(r.correction) : ''}`),
    ...u.roles.slice().sort((a, b) => +new Date(b.start) - +new Date(a.start)).map(r => `${day(r.start)} · ${e(roleLabel(r.role))} ${r.status === 'Active' ? 'started' : '· ' + e(r.status.toLowerCase())}`)].slice(0, 12);
  const next = `<section class="ur-side"><h3>What happens next</h3><ol><li>You save. Removed roles stop at once.</li>${approve ? '<li>Added roles work at once: you are the final approver.</li>' : `<li>Added roles show “Waiting for the EO”.</li><li>${whoApproves(ctx)} approves, or sends it back with a note.</li><li>Approved roles work at the next sign-in.</li>`}</ol></section>`;
  const removable = approve && !u.self && !eoRow && activeRoles.length;
  // Sign-in help (IA-G3, IA-G6): a new temporary password, an urgent suspension, or reinstating. The server decides who may do it for whom
  // (administrator for workers, EO for administrators, DC for the EO); a refusal says why in plain words.
  const isAdmin = activeRoles.some(r => /-administrator$/.test(r.role) || r.role === 'appointed-administrator');
  const helper = !u.self && !eoRow && (manage || remove || approve) && (!isAdmin || approve);
  // One role at a time (ChatGPT Phase 2 round 3): pause or resume a single role here, without touching the person's other roles or temples.
  const paused = u.roles.filter(r => r.status === 'Paused');
  const pauseHelp = !u.self && (manage || remove || approve) && (activeRoles.length || paused.length) ? `<section class="ur-side" data-pause-roles><h3>Pause one role</h3>` +
    `<p class="muted">Stops just that role here, at once. The person's other roles and other temples are not touched.</p>` +
    activeRoles.map(r => `<details><summary>Pause ${e(roleLabel(r.role))}</summary><form data-drawer-form data-form="seat-suspend" action="/v1/staff/seat-suspend" method="post">${hidden('account', u.accountId)}${hidden('assignment', r.assignmentId)}` +
      `<label>Why <input name="reason" required minlength="5" maxlength="200" placeholder="For example: cash difference under review"></label>` +
      `<label>Confirm with your own password<input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>` +
      `<button type="submit" class="danger">Pause this role</button><p role="alert" data-form-error></p></form></details>`).join('') +
    paused.map(r => `<details open><summary>${e(roleLabel(r.role))} is paused${(r as { pausedReason?: string }).pausedReason ? ': ' + e((r as { pausedReason?: string }).pausedReason!) : ''}</summary><form data-drawer-form data-form="seat-reinstate" action="/v1/staff/seat-reinstate" method="post">${hidden('account', u.accountId)}${hidden('assignment', r.assignmentId)}` +
      `<label>Why <input name="reason" required minlength="5" maxlength="200"></label>` +
      `<label>Confirm with your own password<input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>` +
      `<button type="submit">Resume this role</button><p role="alert" data-form-error></p></form></details>`).join('') + '</section>' : '';
  const suspendedBanner = u.suspended ? `<p class="ur-banner" data-suspended><b>Suspended.</b> ${e(u.suspended.reason)}${u.suspended.removalRequested ? ' The administrator asked for this person to be removed. The Executive Officer decides.' : ''} Their roles are kept; they cannot sign in.</p>` : '';
  const help = helper ? `<section class="ur-side"><h3>Sign-in help</h3>` +
    `<details><summary>Give a new temporary password</summary><form data-drawer-form data-form="user-reset" action="/v1/staff/password-reset" method="post">${hidden('account', u.accountId)}` +
    `<label>New temporary password<input name="password" type="password" autocomplete="new-password" minlength="15" maxlength="256" required></label>` +
    `<label>Why <input name="reason" required minlength="5" maxlength="200" placeholder="For example: forgot the password"></label>` +
    `<label>Confirm with your own password<input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>` +
    `<p class="consequence">They are signed out now. The password works once, for 24 hours, and they must choose their own at first sign-in. Hand it over in person or by phone, never in writing.</p>` +
    `<button type="submit">Set temporary password</button><p role="alert" data-form-error></p></form></details>` +
    (u.suspended ? `<details open><summary>Allow sign-in again</summary><form data-drawer-form data-form="user-reinstate" action="/v1/staff/reinstate" method="post">${hidden('account', u.accountId)}` +
      `<label>Why <input name="reason" required minlength="5" maxlength="200"></label>` + `<label>Confirm with your own password<input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>` +`<button type="submit">Reinstate</button><p role="alert" data-form-error></p></form></details>`
      : `<details><summary>Suspend now</summary><form data-drawer-form data-form="user-suspend" action="/v1/staff/suspend" method="post" data-confirm="Signs this person out now and stops sign-in. Roles and records stay.">${hidden('account', u.accountId)}` +
      `<label>Why <input name="reason" required minlength="5" maxlength="200" placeholder="For example: cash difference under review"></label>` +
      `<label>Confirm with your own password<input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>` +
      (approve ? '' : `<label class="check"><input type="checkbox" name="requestRemoval" value="yes"> Ask the Executive Officer to remove this person</label>`) +
      `<p class="consequence">Immediate and reversible. The Executive Officer decides about removal.</p><button type="submit" class="danger">Suspend</button><p role="alert" data-form-error></p></form></details>`) + `</section>` : '';
  const removal = removable ? `<section class="ur-side ur-danger"><h3>Remove this person</h3><form data-drawer-form data-form="user-remove" action="/v1/users/remove" method="post" data-confirm="Takes away every role and signs them out now. Their records and history stay. You can add roles again later.">${hidden('account', u.accountId)}` +
      `<label>Confirm with your own password<input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>` +`<p>Takes away every role and stops sign-in now. Their records and history stay. You can add them back later.</p><button type="submit" class="danger">Remove this person</button><p role="alert" data-form-error></p></form></section>` : '';
  return drawer({ id: 'page-title', title: u.name + (u.self ? ' (you)' : ''), subtitle: ctx.temple, close: usersUrl, back: usersUrl, backLabel: 'All users',
    body: head + suspendedBanner + selfNote + `<div class="ur-split"><section class="ur-main"><h3>Roles</h3>${form}${acting.length ? `<p class="muted">Acting for someone: ${acting.map(r => e(roleLabel(r.role)) + ' for ' + e(nameOf(ctx, r.delegatedBy))).join(', ')}. Change these under acting arrangements.</p>` : ''}</section>` +
      `<aside class="ur-aside"><span id="photo"></span>${photoSection(ctx, u)}${help}${pauseHelp}${editable ? next : ''}<section class="ur-side"><h3>History</h3>${history.length ? `<p class="ur-history">${history.join('<br>')}</p>` : '<p class="muted">Nothing yet.</p>'}</section>${removal}</aside></div>` });
}

const contractorDuties = ['Maintenance', 'Cleaning and sanitation', 'Electrical', 'Plumbing', 'Gardening'];
export function addPersonPage(ctx: UsersContext) {
  const { approve } = can(ctx);
  const step = (n: number, title: string, body: string) => `<section class="ur-step"><h3><span class="ur-num">${n}</span>${title}</h3>${body}</section>`;
  const who = `<div class="ur-grid"><label>Full name<input name="name" required minlength="3" maxlength="80" autocomplete="off"></label>` +
    `<label>Mobile number<input name="mobile" type="tel" inputmode="numeric" pattern="(\\+91)?[6-9][0-9]{9}" maxlength="13" autocomplete="off"><small>10 digits. Colleagues see it so they can call.</small></label>` +
    `<label>Sign-in name<input name="login" required pattern="[a-z0-9][a-z0-9._\\-]{2,59}" maxlength="60" autocomplete="off" spellcheck="false" data-login-from-name><small>Lowercase, for example ravi.kumar.</small></label>` +
    `<label>Temporary password<input type="password" name="password" required minlength="15" maxlength="256" autocomplete="new-password"><small>At least 15 characters. Tell the person privately.</small></label></div>` +
    `<fieldset class="ur-kind"><legend>This person is</legend><label class="check"><input type="radio" name="kind" value="staff" checked> Temple staff</label><label class="check"><input type="radio" name="kind" value="contractor"> A contractor's worker</label></fieldset>` +
    `<details class="ur-contractor" data-contractor-fields><summary>Contractor details (only for a contractor's worker)</summary><label>Contractor firm<input name="contractor.firm" maxlength="80" autocomplete="off"></label>` +
    contractorDuties.map(d => `<label class="check"><input type="checkbox" name="contractor.duties[]" value="${e(d)}"> ${e(d)}</label>`).join('') + '<p class="hint">A contractor\'s worker cannot hold approval, money or staff roles.</p></details>' +
    (can(ctx).photos ? `<div class="ur-photo ur-photo-new" data-staff-photo data-pending><div class="ur-photo-row"><div class="ur-photo-frame" data-photo-frame>No photo yet</div><div><b>Staff photo (optional)</b>` +
      `<p class="ur-photo-hint">${photoHint}</p>${picker('Choose photo')}<p role="status" data-photo-status>The app checks that there is exactly one face before saving. You can also add it later.</p></div></div></div>` : '');
  const roles = `<p class="ur-lead">Tick one or more roles. You can also send with no role and add roles later.</p>${roleFields(ctx)}<label class="ur-date">Roles last until<input type="date" name="validUntil" required value="${defaultEnd()}"></label>`;
  const send = `<p class="consequence">${approve ? 'You are the EO: the person can sign in as soon as you send.' : `The person can sign in once ${whoApproves(ctx)} approves.`}</p><button type="submit">${approve ? 'Add the person' : 'Send to the EO'}</button> <a href="${usersUrl}">Cancel</a><p role="alert" data-form-error></p>`;
  const bring = `<section class="ur-step" data-bring-person><details><summary><b>This person already works at another temple</b></summary>` +
    `<p class="hint">Use their sign-in name. They keep one identity and their seats at the other temple; ${approve ? 'the roles here work as soon as you send.' : 'the Executive Officer here approves the roles.'} Nothing about their other temple is shown to you.</p>` +
    `<form class="ur-form" data-drawer-form data-form="user-bring" action="/v1/users/bring" method="post">${hidden('key', key())}` +
    `<label>Their sign-in name<input name="login" required pattern="[a-z0-9][a-z0-9._\\-]{2,59}" maxlength="60" autocomplete="off" spellcheck="false"></label>` +
    `${roleFields(ctx)}<label class="ur-date">Roles last until<input type="date" name="validUntil" required value="${defaultEnd()}"></label>` +
    `<button type="submit">${approve ? 'Add the roles here' : 'Send to the EO'}</button><p role="alert" data-form-error></p></form></details></section>`;
  return drawer({ id: 'page-title', title: 'Add a person', subtitle: ctx.temple, close: usersUrl, back: usersUrl, backLabel: 'All users',
    body: `<p class="task-start">One page, three parts. ${approve ? 'Press Add the person at the bottom.' : 'Press Send to the EO at the bottom; the EO approves the person and their roles together.'}</p>` +
      `<form class="ur-form" data-drawer-form data-form="user-add" action="/v1/users/add" method="post">${hidden('key', key())}${step(1, 'Who is it?', who)}${step(2, 'What will they do?', roles)}${step(3, 'Check and send', send)}</form>` + bring });
}
