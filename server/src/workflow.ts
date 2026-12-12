import { escapeHtml as e } from './drawer.ts';

// Task vocabulary only enriches routes that the current assignment already has.
const tasks: Record<string, string> = {
  '/ministry/modules': 'activate approve open module requests',
  '/ministry/registry': 'review approve temple registration changes',
  '/ministry/registry/onboard': 'create add register temple',
  '/ministry/catalogue': 'review darshan seva offerings',
  '/ministry/funds': 'donations hundi receipts',
  '/ministry/hospitality': 'rooms bookings meals',
  '/ministry/stores': 'purchase stock delivery',
  '/ministry/oversight': 'inspect red flag visit',
  '/temple/catalogue': 'set up darshan seva offerings prices rates slots tariffs',
  '/temple/counter': 'find booking hold reference receipt ticket',
  '/temple/counter/tills': 'open close cash till opening float balance',
  '/temple/reprints': 'review reprint requests duplicate tickets',
  '/temple/gate': 'scan admit verify tickets QR',
  '/temple/refunds': 'refund payment cancellation',
  '/temple/finance': 'reconcile payments settlement',
  '/temple/donations': 'record donation collect money receipt',
  '/temple/donations/reconcile': 'match deposits bank receipts',
  '/temple/hundi': 'count cash box seal witness remit',
  '/temple/accommodation': 'book a room find guest check in check out arrivals departures',
  '/temple/accommodation/housekeeping': 'clean inspect room ready',
  '/temple/stores': 'buy purchase request order receive goods ingredients stock delivery issue supplier',
  '/temple/kitchen': 'cook prepare meals ingredients batches stock',
  '/temple/prasada': 'serve food meals coupons',
  '/temple/assets': 'report fault repair equipment',
  '/temple/rituals': 'schedule priest seva festival',
  '/temple/governance': 'committee resolutions court orders audit objections',
  '/temple/staffing': 'staff shifts attendance payroll workers budget',
  '/temple/institutions': 'hall marriage goshala education',
  '/temple/oversight': 'inspection visits red flag remediation',
  '/temple/tenders': 'bid award contract works',
  '/temple/heritage': 'jewellery custody valuables',
  '/temple/festivals': 'festival events crowd control',
  '/temple/amenities': 'pilgrim services deposits claim tokens',
  '/temple/sanitation': 'cleaning inspection rounds',
  '/temple/estate': 'rent lease property land',
  '/temple/grievances': 'complaint case follow up',
  '/temple/devotee': 'devotee services',
  '/temple/hospitality-accounts': 'rooms payments refunds deposits',
  '/temple/devices': 'assign printer counter scanner',
  '/audit': 'trace history evidence receipt',
};
export function taskWords(href: string, issue = false) {
  return href === '/temple/counter' && issue ? 'sell tickets print tickets take payment reserve places ' + tasks[href] : tasks[href] ?? '';
}
export function matchesTask(query: string, ...fields: string[]) {
  const text = fields.join(' ').toLowerCase().replaceAll('-', ' ');
  return query.toLowerCase().trim().split(/[\s-]+/).every(word => text.includes(word));
}

// The caller chooses the current step from live server state. Never imply completion from a click.
export function guide(title: string, detail: string, stages: string[] = [], current = 0, link?: [string, string]) {
  const steps = stages.map((label, i) =>
    `<li${i === current ? ' aria-current="step"' : ''}>${i < current ? '✓' : i + 1} ${e(label)}</li>`).join('');
  return `<section class="work-guide" aria-label="Task guidance"><div>${steps ? '<ol>' + steps + '</ol>' : ''}<strong>${e(title)}</strong><p>${e(detail)}</p></div>` +
    (link ? `<a href="${e(link[0])}">${e(link[1])} →</a>` : '') + '</section>';
}
