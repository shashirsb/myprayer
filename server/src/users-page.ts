import type { makeAccess } from './access.ts';
import { drawer, escapeHtml as e } from './drawer.ts';
import { chip } from './layout.ts';
import { roleLabel } from './module-milestones.ts';
import type { People } from './eticket-path.ts';

type Users = Awaited<ReturnType<ReturnType<typeof makeAccess>['usersAndRoles']>>;
const date = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase();
const pretty = (phone: string) => phone.replace(/^(\d{5})(\d{5})$/, '$1 $2');

// Users & Roles: one line per person, name and work phone first, the jobs they do in plain words. Sign-in name, staff ID, dates and
// the permission list are kept under "More details". Search and the role filter are unchanged (same GET form, same names).
export function usersPage(temple: string, users: Users, manage: boolean, role = '', query = '', people: People = {}) {
  const phones = new Map<string, string>();
  for (const list of Object.values(people)) for (const p of list) if (p.login && p.phone) phones.set(p.login, p.phone);
  const roles = [...new Set(users.flatMap(u => u.roles.map(r => r.role)))].sort((a, b) => roleLabel(a).localeCompare(roleLabel(b)));
  const active = users.filter(u => u.roles.some(r => r.status === 'Active'));
  const matches = users.filter(u => (!role || u.roles.some(r => r.role === role)) &&
    [u.name, u.person, u.login, ...u.roles.flatMap(r => [r.role, roleLabel(r.role), r.station])].some(s => s?.toLowerCase().includes(query.trim().toLowerCase())));
  const controls = '<form class="inline users-find" method="get" action="/temple/users">' +
    '<label>Find a person<input type="search" name="q" placeholder="Name or job" value="' + e(query) + '"></label>' +
    '<label>Job<select name="role"><option value="">All jobs</option>' +
    roles.map(r => '<option value="' + e(r) + '"' + (role === r ? ' selected' : '') + '>' + e(roleLabel(r)) + '</option>').join('') +
    '</select></label><button type="submit">Find</button>' + (query || role ? '<a href="/temple/users">Show everyone</a>' : '') + '</form>' +
    (query || role ? `<p class="muted" role="status">${matches.length} of ${users.length} users shown</p>` : '');
  const rows = matches.map(u => {
    const phone = phones.get(u.person) ?? phones.get(u.login ?? '');
    const state = !u.enabled ? chip('Cannot sign in', 'danger') : active.includes(u) ? '' : chip('No active job', 'neutral');
    const jobs = [...new Set(u.roles.filter(r => r.status === 'Active').map(r => roleLabel(r.role)))];
    const other = u.roles.filter(r => r.status !== 'Active').map(r => roleLabel(r.role) + ' (' + r.status.toLowerCase() + ')');
    return `<li class="ap-person" data-person="${e(u.person)}"><span class="person-avatar" aria-hidden="true">${e(initials(u.name))}</span>` +
      `<div class="ap-person-body"><strong>${e(u.name)}${u.self ? ' (you)' : ''}</strong> ` +
      (phone ? `<a href="tel:+91${e(phone)}">Call ${e(pretty(phone))}</a> ` : '') + state +
      `<small>${e([...jobs, ...other].join(' · ') || 'No job')}</small>` +
      `<details class="ap-more"><summary>More details</summary><p class="muted">Sign-in name <code>${e(u.login ?? '—')}</code> · Staff ID <code>${e(u.person)}</code></p><ul class="ap-roles">` +
      u.roles.map(r => '<li><b>' + e(roleLabel(r.role)) + '</b> · ' + e(r.status) + (r.station ? ' · counter or gate ' + e(r.station) : '') +
        '<span class="muted"> · ' + date(r.start) + ' to ' + (r.end ? date(r.end) : 'no end date') +
        (r.delegatedBy ? ' · acting for ' + e(r.delegatedBy) : '') + (r.vendor ? ' · vendor ' + e(r.vendor) : '') + '</span>' +
        '<details><summary>What this job can do (' + r.permissions.length + ')</summary><ul>' +
        r.permissions.map(p => '<li>' + e(p.replaceAll('.', ' ').replaceAll('_', ' ')) + '</li>').join('') + '</ul></details></li>').join('') +
      '</ul></details></div></li>';
  });
  const list = `<ul class="ap-people ap-people-all" data-users-roles aria-label="Temple users and assignments">${rows.join('') ||
    `<li class="muted">${users.length ? 'Nobody matches. Choose Show everyone.' : 'Nobody has a job at this temple yet.'}</li>`}</ul>`;
  return drawer({ id: 'page-title', title: 'Users & Roles', subtitle: temple, close: '/temple',
    body: `<p class="task-start">${active.length} people are working here. Call anyone from this list.` +
      (manage ? ' To give someone a job or take one away, open <a href="/temple/staff">Staff and roster</a>.' : '') + '</p>' + controls + list });
}
