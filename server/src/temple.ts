import { readFile } from 'node:fs/promises';
import { drawer, escapeHtml } from './drawer.ts';
import { catalogueUrl } from './ticketing-drawer.ts';
const settingsUrl = '/temple?area=tariff&view=settings';
import { permissionConditions } from './roles.ts';
import type { makeAccess } from './access.ts';

type Profile = Awaited<ReturnType<ReturnType<typeof makeAccess>['profile']>>;
type Active = NonNullable<Profile['active']>;
const escape = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
// Approved Wave 1 module artwork. Areas without an approved illustration render without one.
const areaArt: Record<string, string> = {
  ticket: 'module-1', admission: 'module-1', refund: 'module-1', donation: 'module-2', hundi: 'module-2', finance: 'module-2',
  adjustment: 'module-2', room: 'module-3', ritual: 'module-4', meal: 'module-5', work: 'module-6', asset: 'module-6', estate: 'module-6',
  // Identity & Access illustrations (original line art, assets/staff/art/*.svg).
  temple: 'temple', staff: 'staff', tariff: 'tariff', photo: 'photo', audit: 'audit', governance: 'governance', support: 'support',
  device: 'device', queue: 'gate', incident: 'gate', visitor: 'gate', tender: 'tender', module: 'staff',
};
const vectorArt = new Set(['temple', 'staff', 'tariff', 'photo', 'audit', 'governance', 'support', 'device', 'gate', 'tender', 'role-select', 'role-select-wide']);
const staffArt = new Set(['temple-login', 'temple-hero', 'drawer-rangoli', ...Object.values(areaArt)]);
export async function staffImage(name: string): Promise<{ body: Buffer; type: string } | null> {
  if (vectorArt.has(name)) return { body: await readFile(new URL('../assets/staff/art/' + name + '.svg', import.meta.url)), type: 'image/svg+xml' };
  return staffArt.has(name) ? { body: await readFile(new URL('../assets/staff/art/' + name + '.jpg', import.meta.url)), type: 'image/jpeg' } : null;
}
const title = (value: string) => value.replace(/[._-]/g,' ').replace(/^./, first => first.toUpperCase());

export function templePage(active: Active, selected: string | null, permission: string | null = null, hasCatalogue = false, moduleDrawer?: string) {
  const groups = new Map<string, string[]>();
  for (const permission of active.permissions) {
    const area = permission.split('.')[0];
    const actions = groups.get(area) ?? [];
    actions.push(permission);
    groups.set(area, actions);
  }
  if (selected && !groups.has(selected)) return null;
  if (permission && !(selected && groups.get(selected)!.includes(permission))) return null;
  const open = !!selected;
  const fields = [['Institution',active.institution],['Jurisdiction',active.jurisdiction],['Station',active.station],
    ['Shift',active.shift],['Case',active.caseId],['Work order',active.workOrderId]];
  const scope = fields.filter(([,value]) => value).map(([label,value]) =>
    '<dt>' + label + '</dt><dd>' + escape(value!) + '</dd>').join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Temple workspace · MyPrayer</title><link rel="stylesheet" href="/staff/temple.css"><link rel="stylesheet" href="/staff/drawer.css"><script type="module" src="/staff/drawer.js"></script><script type="module" src="/staff/step-up.js"></script><script type="module" src="/staff/gate.js"></script></head><body>
  <header${open ? ' inert' : ''}><a class="brand" href="/temple">pray<span></span></a><nav><a href="/temple">Temple overview</a><a href="/staff/sign-in?manage">My assignment</a></nav></header>
  <main${open ? ' inert' : ''}><section class="hero"><img src="/staff/art/temple-hero" alt=""><p class="institution">${escape(active.institution)}</p><h1>Temple workspace</h1>
  <h2>${escape(title(active.role))}</h2></section><dl>${scope}</dl><h2>Your access</h2>
  <section class="areas">${Array.from(groups, ([area,actions]) =>
    `<a data-opens-drawer href="${area === 'tariff' && hasCatalogue ? escapeHtml(catalogueUrl) : area === 'registry' && hasCatalogue ? escapeHtml(settingsUrl) : '/temple?area=' + encodeURIComponent(area)}">${areaArt[area] ? `<img src="/staff/art/${areaArt[area]}" alt="">` : ''}<strong>${area === 'tariff' && hasCatalogue ? 'E-ticketing' : area === 'registry' && hasCatalogue ? 'Temple registry and modules' : escape(title(area))}</strong><small>${actions.length} assigned ${actions.length === 1 ? 'permission' : 'permissions'}</small></a>`).join('')}</section></main>
  ${moduleDrawer ?? (selected ? drawerFor(active, selected, permission, groups.get(selected)!, scope) : '')}</body></html>`;
}

function drawerFor(active: Active, area: string, permission: string | null, permissions: string[], scope: string) {
  const base = '/temple';
  const areaUrl = base + '?area=' + encodeURIComponent(area);
  if (!permission) {
    return drawer({ id: 'area-title', title: title(area), close: base, subtitle: active.institution, body:
      `<ul class="links">${permissions.map(p => `<li><a data-drawer-link href="${escapeHtml(areaUrl + '&permission=' + encodeURIComponent(p))}">${escapeHtml(title(p))} ›</a></li>`).join('')}</ul>` +
      `<h3>Assigned scope</h3><dl>${scope}</dl>` });
  }
  const conditions = permissionConditions(permission);
  return drawer({ id: 'permission-title', title: title(permission), subtitle: title(area), close: base, back: areaUrl, body:
    `<p>Granted by your <strong>${escapeHtml(title(active.role))}</strong> assignment.</p><h3>Conditions</h3>` +
    (conditions.length ? `<ul>${conditions.map(c => '<li>' + escapeHtml(c) + '</li>').join('')}</ul>` : '<p>Applies within your assigned institution.</p>') +
    `<h3>Assigned scope</h3><dl>${scope}</dl>` });
}
