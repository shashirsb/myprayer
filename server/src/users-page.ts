import type { makeAccess } from './access.ts';
import { drawer, escapeHtml as e } from './drawer.ts';
import { table, chip } from './layout.ts';

type Users = Awaited<ReturnType<ReturnType<typeof makeAccess>['usersAndRoles']>>;
const label = (role: string) => role.replaceAll('-', ' ').replace(/\b\w/g, c => c.toUpperCase());
const date = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });

export function usersPage(temple: string, users: Users, manage: boolean, role = '', query = '') {
  const roles = [...new Set(users.flatMap(u => u.roles.map(r => r.role)))].sort();
  const active = users.filter(u => u.roles.some(r => r.status === 'Active'));
  const matches = users.filter(u => (!role || u.roles.some(r => r.role === role)) &&
    [u.name, u.person, u.login, ...u.roles.flatMap(r => [r.role, label(r.role), r.station])].some(s => s?.toLowerCase().includes(query.trim().toLowerCase())));
  const controls = '<form class="inline" method="get" action="/temple/users">' +
    '<label>Find a person<input type="search" name="q" placeholder="Name, username or counter" value="' + e(query) + '"></label>' +
    '<label>Role<select name="role"><option value="">All roles</option>' +
    roles.map(r => '<option value="' + e(r) + '"' + (role === r ? ' selected' : '') + '>' + e(label(r)) + '</option>').join('') +
    '</select></label><button type="submit">Find users</button><a href="/temple/users">Clear</a></form>';
  const list = table({ caption: 'Temple users and assignments', head: ['Name', 'Username', 'Roles', 'Access details'], attrs: 'data-users-roles',
    empty: users.length ? 'No matches. Clear the filters to see everyone.' : 'No users have been assigned to this temple.',
    rows: matches.map(u => [
      '<strong>' + e(u.name) + '</strong>' + (u.self ? ' (you)' : '') + '<br>' + chip(!u.enabled ? 'Disabled' : active.includes(u) ? 'Active' : 'No active role', active.includes(u) ? 'ok' : 'neutral'),
      e(u.login ?? '—'),
      u.roles.map(r => e(label(r.role)) + (r.station ? ' · ' + e(r.station) : '') + (r.status !== 'Active' ? ' (' + r.status + ')' : '')).join('<br>'),
      '<details><summary>View assignments (' + u.roles.length + ')</summary><p>Staff ID ' + e(u.person) + '</p>' +
      u.roles.map(r => '<p><strong>' + e(label(r.role)) + '</strong> · ' + r.status + '<br>' + date(r.start) + ' – ' + (r.end ? date(r.end) : 'No end date') +
        (r.delegatedBy ? '<br>Delegated by ' + e(r.delegatedBy) : '') + (r.vendor ? '<br>Vendor ' + e(r.vendor) : '') +
        '</p><details><summary>Assigned permissions (' + r.permissions.length + ')</summary><ul>' +
        r.permissions.map(p => '<li>' + e(p.replaceAll('.', ' ').replaceAll('_', ' ')) + '</li>').join('') + '</ul></details>').join('') + '</details>',
    ]) });
  return drawer({ id: 'page-title', title: 'Users & Roles', subtitle: temple, close: '/temple',
    body: '<p><strong>' + active.length + ' active users</strong> · ' + roles.length + ' distinct roles · ' + matches.length + ' of ' + users.length + ' users shown</p>' +
      '<p>Each person appears once. Choose a role to find who holds it, then open View assignments to check dates and permissions.</p>' +
      (manage ? '<p><a href="/temple/staff">Manage staff and roster requests</a></p>' : '') + controls + list });
}
