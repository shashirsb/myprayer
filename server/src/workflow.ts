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
  '/temple/counter/tickets': 'assign tickets counter restrict offerings darshan seva quick print sales pause',
  '/temple/counter/tills': 'open close cash till opening float balance change money handover hand over start finish shift drawer supervisor collect accept payments',
  '/temple/reprints': 'review reprint requests duplicate tickets',
  '/temple/gate': 'scan admit verify tickets QR',
  '/temple/refunds': 'refund payment cancellation',
  '/temple/finance': 'reconcile payments settlement',
  '/temple/donations': 'record donation collect money receipt',
  '/temple/donations/reconcile': 'match deposits bank receipts',
  '/temple/hundi': 'count cash box seal witness remit',
  '/temple/accommodation': 'book a room find guest check in check out checkin checkout arrivals departures front desk key stay reservation',
  '/temple/accommodation/housekeeping': 'clean inspect room ready housekeeping dirty release',
  '/temple/stores': 'buy purchase request order receive goods ingredients stock delivery issue supplier replenish vendor inventory',
  '/temple/kitchen': 'cook prepare meals ingredients batches stock',
  '/temple/prasada': 'serve food meals coupons',
  '/temple/assets': 'report fault repair equipment',
  '/temple/assets/register': 'asset register add asset custodian look after equipment property list',
  '/temple/assets/check': 'check assets verify asset physical check photo',
  '/temple/assets/repairs': 'repairs work orders give repair worker sign off',
  '/temple/assets/report': 'report fault broken repair equipment',
  '/temple/assets/lifecycle': 'asset values valuation removal disposal write off move transfer approve',
  '/temple/assets/lifecycle/planned': 'planned maintenance servicing schedule spare parts',
  '/temple/assets/lifecycle/tags': 'qr tag scan label asset',
  '/temple/assets/lifecycle/depreciation': 'yearly depreciation book value financial year accounts',
  '/temple/assets/bills': 'contractor bills maintenance invoice payment rework',
  '/temple/rituals': 'ritual calendar today schedule priest seva festival my rituals',
  '/temple/rituals/calendar': 'ritual calendar dates seva priest festival tithi coming up',
  '/temple/rituals/new': 'plan ritual schedule seva repeat daily weekly festival tithi',
  '/temple/rituals/blackouts': 'closed days blackout eclipse mourning no rituals',
  '/temple/rituals/sources': 'festival dates panchanga tithi adopt calendar source',
  '/temple/rituals/qualifications': 'priests qualification certificate verify seva requires',
  '/temple/rituals/reconciliation': 'refunds cancelled ritual devotee bookings',
  '/temple/rituals/notifications': 'notifications rituals given moved cancelled',
  '/temple/ritual-operations': 'ritual operations part day closure seva rate priest pay endowment materials remuneration',
  '/ministry/rituals/sources': 'festival dates panchanga edition tithi statewide propose approve',
  '/ministry/rituals/rules': 'ritual rules cr department decision district',
  '/temple/deity-visits': 'deity home visit utsava murti house devotee book per day rent send out return',
  '/temple/governance': 'committee resolutions court orders audit objections',
  '/temple/verification': 'verification queue workflow verifier check request review pending shared approval',
  '/temple/users': 'users roles people team staff directory permissions username account assignment supervisor who help',
  '/temple/staffing': 'staff shifts attendance payroll workers budget',
  '/temple/institutions': 'hall marriage goshala education',
  '/temple/oversight': 'inspection visits red flag remediation',
  '/temple/tenders': 'bid award contract works',
  '/temple/heritage': 'jewellery custody valuables',
  '/temple/festivals': 'festival events crowd control',
  '/temple/amenities': 'pilgrim services deposits claim tokens',
  '/temple/amenities/counters': 'counters footwear cloak room phone deposit bathing rest hall tonsure parking add a counter hours',
  '/temple/amenities/prices': 'prices fees charge approve price counter free',
  '/temple/amenities/claims': 'lost token lost pass claim count handover disagreement uncollected items disposal decide',
  '/temple/amenities/services': 'vehicle services vahana pooja bookings approve service',
  '/temple/amenities/routes': 'routes shuttles padayatra publish pilgrim route',
  '/temple/amenities/work': 'barber priest chair tonsure vehicle service mark done',
  '/temple/sanitation': 'cleaning inspection rounds',
  '/temple/sanitation/decisions': 'cleaning approve checklist contractor engagement invoice payment decisions',
  '/temple/sanitation/rounds': 'cleaning rounds inspection reinspection scheduled late',
  '/temple/sanitation/actions': 'cleaning fixes corrective actions repairs',
  '/temple/sanitation/areas': 'cleaning areas toilets blocks add an area',
  '/temple/sanitation/checklists': 'cleaning checklists draft approve version',
  '/temple/sanitation/schedule': 'schedule cleaning rounds',
  '/temple/sanitation/contracts': 'cleaning contractors crews engagements invoices payouts',
  '/temple/sanitation/stock': 'cleaning supplies consumables stock phenyl',
  '/temple/sanitation/report': 'cleaning report',
  '/temple/sanitation/notifications': 'cleaning messages sms notifications',
  '/temple/estate': 'rent lease property land',
  '/temple/estate/properties': 'property properties land shop building register add propose auction encroachment deed',
  '/temple/estate/leases': 'lease leases tenant renew close approve revise rent agreement',
  '/temple/estate/rent': 'rent demand receipt payment tenant owes late pay collect books agree',
  '/temple/estate/bank': 'bank statement import reconcile journal export accountant',
  '/temple/grievances': 'complaint case follow up report issue grievance',
  '/temple/devotee': 'devotee services',
  '/temple/hospitality-accounts': 'rooms payments refunds deposits',
  '/temple/reports': 'reports analytics collection summary transactions register seva darshan ticket numbers pdf csv excel print monthly',
  '/temple/devices': 'assign printer counter scanner',
  '/temple/counters': 'create counter add counter assign worker cashier put on counter close counter cash handover count confirm',
  '/temple/catalogue/new': 'add create darshan seva offering',
  '/temple/catalogue/statewide': 'adopt statewide offering definition',
  '/temple/settings': 'change temple service settings registry',
  '/temple/gate/exceptions': 'early late scan admission exception quarantine',
  '/temple/donations/corrections': 'correct void replace donation receipt',
  '/temple/donations/certificates': 'issue revoke donation certificate',
  '/temple/donations/ledger': 'donation deposit journal ledger entries',
  '/temple/donations/funds': 'funds fund heads general annadana renovation goshala income account propose new fund stop rename',
  '/temple/hundi/valuables': 'value verify custody valuables transfer disposal',
  '/temple/accommodation/setup': 'configure rooms facilities room types rates prices',
  '/temple/prasada/setup': 'configure meals prices slots stock portions items offerings serving times',
  '/temple/prasada/times': 'serving times slots capacity open close how many can be served',
  '/temple/prasada/serve': 'serve prasada coupon number meal plate scan hand out',
  '/temple/prasada/give': 'give issue prasada coupons sell take money meal',
  '/temple/policies': 'review policy changes refunds admission cash tills',
  '/temple/upi-setup': 'upi razorpay qr payment gateway keys webhook bank account set up',
  '/audit/lineage': 'trace ticket payment receipt history',
  '/audit/funds': 'trace donation hundi deposit history',
  '/audit/hospitality': 'trace room booking meal coupon history',
  '/ministry/districts': 'find temples jurisdiction district inspection',
  '/ministry/reports': 'reports analytics collection summary temple register seva darshan pdf csv print monthly',
  '/ministry/upi-readiness': 'upi razorpay qr payment readiness temples gateway set up',
  '/ministry/approvals': 'approvals waiting decide approve decline requests district commissioner dc module open e-ticketing staff',
  '/ministry/first-hires': 'first hires new temple staff recruit approve role executive officer deputy commissioner',
  '/ministry/catalogue/publish': 'publish definition statewide darshan seva',
  '/ministry/hospitality/rules': 'review accommodation room food rules',
  '/ministry/rituals': 'check ritual calendar temple ritual calendars priests overdue services district',
  '/ministry/governance': 'review government cases court orders findings',
  '/ministry/institutions': 'hall education scholarship goshala affiliates',
  '/ministry/oversight/flags': 'review red flag remediation response closure',
  '/ministry/oversight/visits': 'inspection visit findings',
  '/ministry/oversight/exports': 'request approve evidence export',
  '/ministry/oversight/rules': 'review escalation threshold deadlines',
  '/ministry/tenders': 'contracts bids works procurement',
  '/ministry/heritage': 'jewellery custody inspection insurance',
  '/ministry/festivals': 'festival incidents crowds reviews',
  '/ministry/amenities': 'pilgrim services parking deposits claims',
  '/ministry/sanitation': 'cleaning inspections overdue rounds',
  '/ministry/estate': 'property leases rent arrears',
  '/ministry/grievances': 'complaints overdue service resolution',
  '/ministry/devotee/revisions': 'review revised offerings changes',
  '/ministry/devotee/rules': 'review rules online devotee services',
  '/ministry/assets': 'asset verification maintenance repairs',
  '/ministry/modules/finance': 'financial evidence oversight',
  '/ministry/modules/performance': 'service performance indicators',
  '/ministry/modules/governance': 'government case decisions',
  '/ministry/modules/inspections': 'assigned inspections follow up',
  '/temple/governance/committee': 'committee meetings minutes resolutions vote agenda follow-up chairperson members',
  '/temple/governance/orders': 'court orders directions comply hearing stay verify',
  '/temple/governance/objections': 'cases objections findings audit answer inspection',
  '/temple/staffing/contract': 'contract workers engage engagement labour budget daily rate',
  '/temple/staffing/team': 'temple staff organization positions holder acting delegation',
  '/temple/staffing/pay': 'pay attendance shifts payroll roster',
  '/temple/staffing/history': 'staffing history records past changes',
  '/temple/procurement': 'indent purchase quotations orders invoices',
  '/temple/staff': 'invite roster roles assignments staff access',
  '/temple/modules': 'request activation setup dependencies',
  '/temple/access': 'check permissions role assignment',
  '/audit': 'trace history evidence receipt',
};
export function taskWords(href: string, issue = false) {
  if (href.includes('desk=guides')) return 'help instructions learn steps tutorial walkthrough';
  if (href.includes('desk=services')) return 'services modules directory';
  if (href.startsWith('/ministry?manage=')) {
    const key = new URLSearchParams(href.split('?')[1]).get('task');
    if (key) return tasks['/ministry/'+key] ?? key;
  }
  return href === '/temple/counter' && issue ? 'sell tickets issue print tickets take payment reserve places resume sale collect payment ' + tasks[href] : tasks[href] ?? '';
}
export function matchesTask(query: string, ...fields: string[]) {
  const text = fields.join(' ').toLowerCase().replaceAll('-', ' ');
  const words = query.toLowerCase().trim().split(/[\s-]+/);
  return words.every(word => text.includes(word) || ['i','my','how','do','the','a','to','can','for','where','is'].includes(word));
}

// The caller chooses the current step from live server state. Never imply completion from a click.
export function guide(title: string, detail: string, stages: string[] = [], current = 0, link?: [string, string]) {
  const steps = stages.map((label, i) =>
    `<li${i === current ? ' aria-current="step"' : ''}>${i < current ? '✓' : i + 1} ${e(label)}</li>`).join('');
  return `<section class="work-guide" aria-label="Task guidance"><div>${steps ? '<ol>' + steps + '</ol>' : ''}<strong>${e(title)}</strong><p>${e(detail)}</p></div>` +
    (link ? `<a href="${e(link[0])}">${e(link[1])} →</a>` : '') + '</section>';
}

// Keep the reason, people involved and point of return together. All values are plain text.
export function resolution(reason: string, steps: string[], contact?: string, link?: [string, string]) {
  return '<div class="resolution"><strong>' + e(reason) + '</strong><b>What needs to happen</b><ol>' +
    steps.map(step => '<li>' + e(step) + '</li>').join('') + '</ol>' +
    (contact ? '<p>For help, contact ' + e(contact) + '.</p>' : '') +
    (link ? '<a href="' + e(link[0]) + '">' + e(link[1]) + ' →</a>' : '') + '</div>';
}
