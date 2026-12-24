import { escapeHtml as e } from './drawer.ts';
import { handoff, nextMilestone } from './module-milestones.ts';
import type { Readiness } from './module-milestones.ts';
import type { Step } from './role-view.ts';
import type { NavGroup } from './layout.ts';

export type HomeAction = { label: string; detail: string; href: string; action: string; alternative?: {href:string; label:string} };

export function homeAction(item?: HomeAction) {
  if (!item) return '';
  return '<div class="home-action"' + (item.label === 'Start here' ? ' data-default-action' : item.action === 'View setup status' && item.label !== 'Ticket sales are not open yet' ? ' data-blocked-action' : '') + ' data-home-action><strong>' + e(item.label) + '</strong>' +
    '<p>' + e(item.detail) + '</p><a class="button" href="' + e(item.href) + '">' + e(item.action) + '</a>' +
    (item.alternative ? '<a class="desk-alternate" href="'+e(item.alternative.href)+'">'+e(item.alternative.label)+'</a>' : '') + '</div>';
}

// Only use queues returned by the signed-in services and destinations in the active navigation.
// A recommendation opens a page. All checks and decisions stay with the receiving module.
export function recommend(nav: NavGroup[], queues: Map<string, Step[]>, ready: Map<string, Readiness>,
  role: string, permissions: string[], modules: Record<string, string[]>) {
  const groups = nav.filter(g => g.id !== 'overview');
  const links = groups.flatMap(g => g.links ?? (g.href ? [{ href: g.href, label: g.label }] : []));
  const canOpen = (href: string) => links.some(l => l.href === href);
  const issue = permissions.includes('ticket.issue') && canOpen('/temple/counter');
  const blocked = ready.get('ticketing')?.open === false;
  const counter = queues.get('counter') ?? [];
  const hold = issue && !blocked && counter.find(s => s.state === 'waiting' && s.href?.startsWith('/temple/counter/holds/'));
  if (hold) return { label: 'Sale in progress', detail: 'Check the payment status before collecting money. ' + (hold.detail ?? ''), href: hold.href!, action: 'Resume sale' };
  for (const key of ['gate', 'counter', 'refunds', 'districts']) {
    const step = queues.get(key)?.find(s => s.state === 'waiting' && s.href && s.href !== '/temple/counter/tills' && (canOpen(s.href) ||
      (key === 'districts' && canOpen('/ministry/districts') && s.href.startsWith('/ministry/districts/'))));
    if (!step) continue;
    if (key === 'districts') return { label: step.title, detail: step.detail ?? '', href: step.href!, action: 'Review temple' };
    return { label: 'Needs your review', detail: step.title, href: step.href!, action: 'Open requests' };
  }
  if (issue && !blocked) {
    const till = counter.find(s => s.href === '/temple/counter/tills');
    const slot = counter.find(s => s.href === '/temple/counter');
    const empty = counter.find(s => s.href === '/temple/counter#open-slots');
    if (till?.href && canOpen(till.href)) return { label: till.state === 'next' ? 'Opening cash needed' : 'Cash till', detail: [till.title, slot?.title.replace(/^Sell /,'Next slot · '), slot?.detail, empty?.title].filter(Boolean).join(' · '),
      href: till.href, action: 'Check my till',
      alternative: slot && till.state === 'next' ? {href: '/temple/counter', label:'Sell tickets by UPI or card'} : undefined };
    if (!slot && empty?.href) return { label: 'No places available', detail: empty.title, href: empty.href, action: 'Check slots' };
    return slot ? { label: 'Next available slot', detail: [slot.title, slot.detail, till?.title].filter(Boolean).join(' · '), href: '/temple/counter', action: 'Sell tickets' }
      : { label: 'Your counter', detail: 'Check upcoming slots and existing bookings before starting a sale.', href: '/temple/counter', action: 'Check availability' };
  }
  let dependency: HomeAction | undefined;
  // Once the temple runs at least one service, "Ask to open another one" is not the day's job: it lives on the Modules page, not on Today.
  const running = [...ready.values()].some(r => r.open);
  for (const group of groups) {
    const href = group.href ?? group.links?.[0]?.href;
    if (!href) continue;
    for (const key of modules[group.id] ?? []) {
      const r = ready.get(key);
      if (!r || r.open) continue;
      const step = nextMilestone(r);
      if (!step) continue;
      if (step.roles.includes(role)) {
        if (!step.action || !step.href || (step.id === 'request' && (running || !permissions.includes('registry.module.request')))) continue;
        return { label: r.label, detail: step.title, href, action: 'Continue setup' };
      }
      // A cashier bound to an open amenity counter works there while ticket sales are not open (src/amenities-desk.ts "My counter").
      const amenity = issue && key === 'ticketing' ? queues.get('amenities')?.find(s => s.href === '/temple/amenities' && canOpen('/temple/amenities')) : undefined;
      if (amenity) return { label: amenity.title, detail: amenity.detail ?? '', href: '/temple/amenities', action: 'Open my counter' };
      const blocker = { label: issue && key === 'ticketing' ? 'Ticket sales are not open yet' : r.label + ' is not open yet', detail: handoff(r, role), href, action: 'View setup status' };
      if (issue && key === 'ticketing') return blocker;
      dependency ??= blocker;
    }
  }
  return dependency;
}
