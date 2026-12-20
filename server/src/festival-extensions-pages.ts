// Screens of the Festival Control extensions (pre-GCP batch 9): /temple/festival-extensions/<festival> with devotee notices and consent, public
// address, counter sales (price lists, sales, voids, closes, journal), attendance feeds, calendar-version reviews, the demand forecast and
// agency referrals; /ministry/festival-extensions with counts per temple and the FV-1 … FV-7 rules. The services authorize every read and
// action (src/festival-extensions.ts, src/festival-planning.ts); these pages only decide what to show.
import { districtName } from './district-name.ts';
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { rupees } from './fund-policy.ts';
import { agencyLabels, ageBandLabels, festivalExtensionRules, paLanguageLabels, paymentModeLabels, referralOutcomeLabels, saleCounterKindLabels } from './festival-extensions-policy.ts';
import { ministryExtensionFigures } from './festival-planning.ts';
import { festivalUrl } from './festival-pages.ts';

import { datesLabel } from './festival-ux.ts';
const e = escapeHtml;
type H = Pick<HospitalityServices, 'festivalExtensions' | 'festivalPlanning' | 'festivalOps' | 'rules'> & { festival: { ctx: { store: Parameters<typeof ministryExtensionFigures>[0] } } };
type Ext = Awaited<ReturnType<HospitalityServices['festivalExtensions']['overview']>>;
type Plan = Awaited<ReturnType<HospitalityServices['festivalPlanning']['overview']>>;
export const extensionsUrl = (id: string) => '/temple/festival-extensions/' + encodeURIComponent(id);
export const ministryExtensionsUrl = '/ministry/festival-extensions';
const label = (pairs: [string, string][], v: string) => pairs.find(([k]) => k === v)?.[1] ?? v;
const textarea = (name: string, text: string, attrs = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const state = (s: string) => ['played', 'approved', 'completed', 'balanced', 'variance-accepted', 'resolved', 'acknowledged', 'closed', 'active'].includes(s) ? chip(s, 'ok')
  : ['failed', 'rejected', 'voided', 'revoked', 'removed'].includes(s) ? chip(s, 'danger') : chip(s, 'warn');
const ruleNote = (v: Ext) => `<details class="note" data-fv-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules FV-1 to FV-7: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department; production use is blocked'}</summary><ul>${
  festivalExtensionRules.map(r => `<li data-rule-state="${e(r.id)}:${e(v.sources[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${v.sources[r.id]?.state === 'approved' ? chip('Approved', 'ok') : v.sources[r.id]?.state === 'approved-synthetic-fixture' ? chip('Approved synthetic fixture (local only)', 'neutral') : chip('Demo default (not approved)', 'warn')}<br>${e(r.rule)}</li>`).join('')}</ul></details>`;

function noticesSection(v: Ext) {
  const f = v.festival;
  const desks = f.counters.filter(c => c.kind === 'help-desk');
  const consent = form('/v1/festival/devotees/consent', 'festival-consent', hidden('festival', f.id) + (desks.length ? select('counter', 'Help desk', [['', 'Control room'], ...desks.map(c => [c.code, `${c.code} · ${c.name}`] as [string, string])]) : '') +
    input('phone', 'Devotee mobile number', 'required pattern="[6-9][0-9]{9}" inputmode="numeric" maxlength="10"') + `<label class="inline"><input type="checkbox" name="consent" value="true" required> The devotee agrees to receive festival updates by SMS for this temple</label>` +
    '<p class="consequence">The number is kept only while consent stands; every message carries an unsubscribe link.</p>', 'Record consent', true);
  if (v.mode !== 'reader') return section('Devotee updates', consent);
  const rows = v.notices.map(n => [e(n.number), e(n.topic), String(n.revision), n.broadcast ? `<span data-broadcast="${e(n.topic)}:sent">${e(n.broadcast)}</span>`
    : v.can.control && n.draftedBy !== v.personId ? form('/v1/festival/notices/broadcast', 'festival-broadcast', hidden('notice', n.id) + hidden('requestKey', key('fbc')), 'Text to devotees', true)
    : `<span data-broadcast="${e(n.topic)}:not-sent">${n.draftedBy === v.personId ? 'Another person sends' : '—'}</span>`]);
  const sent = table({ caption: 'Broadcasts', head: ['Number', 'Notice', 'Queued', 'Suppressed', 'At'], attrs: 'data-broadcasts', rows: v.broadcasts.map(b => [e(b.number), `${e(b.noticeNumber)} r${b.revision}`, `<span data-broadcast-queued="${e(b.number)}:${b.queued}">${b.queued}</span>`, String(b.suppressed), e(ist(b.at))]), empty: 'No broadcasts yet.' });
  return section('Devotee updates', `<p data-consents="${v.consents}">${v.consents} devotee(s) have consented to festival updates at this temple. Up to ${v.settings.maxBroadcastsPerDay} broadcast(s) per day.</p>` +
    table({ caption: 'Current notices', head: ['Notice', 'Topic', 'Revision', 'Devotee SMS'], attrs: 'data-current-notices', rows, empty: 'No published notices.' }) + sent + (v.can.control ? consent : ''));
}
function paSection(v: Ext) {
  if (v.mode !== 'reader') return '';
  const f = v.festival;
  const rows = v.announcements.map(a => [e(a.number), `<span data-pa="${e(a.number)}:${a.status}">${state(a.status)}</span>`, e(a.priority), e(a.zones.join(', ')),
    a.plays.map(p => `<span data-pa-play="${e(a.number)}:${e(p.zone)}:${p.status}">${e(p.zone)} ${p.status}${p.ref ? ' · ' + e(p.ref) : ''}${p.lastError ? ' · ' + e(p.lastError) : ''}</span>`).join('<br>'),
    a.status === 'awaiting-approval' && (v.can.control || v.can.configure || v.can.decide) && a.draftedBy !== v.personId ? form('/v1/festival/announcements/decide', 'festival-pa-decide', hidden('announcement', a.id) + select('decision', 'Decision', [['approve', 'Approve and play'], ['reject', 'Reject']]) +
      input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record', true) : a.status === 'awaiting-approval' ? 'Another person approves' : '']);
  const announce = v.can.control && f.status === 'live' ? form('/v1/festival/announcements', 'festival-pa', hidden('festival', f.id) + hidden('requestKey', key('fpa')) +
    input('zones', 'Zones (comma separated)', `data-rows="zones" required value="${e(f.zones.map(z => z.code).join(','))}"`) + select('priority', 'Priority', [['routine', 'Routine (second person approves)'], ['emergency', 'Emergency (plays at once)']]) +
    paLanguageLabels.filter(([k]) => v.settings.paLanguages.includes(k)).map(([k, l]) => textarea('text_' + k, `Announcement (${l})`, 'required minlength="5" maxlength="400"')).join('') +
    input('repeats', 'Repeats', `type="number" min="1" max="${v.settings.paMaxRepeats}" value="1"`) + input('reason', 'Why', 'required minlength="5" maxlength="250"') +
    '<p class="consequence">Plays through the public-address simulator (no live speakers are connected).</p>', 'Announce', true) : '';
  return section('Public address', table({ caption: 'Announcements', head: ['Number', 'Status', 'Priority', 'Zones', 'Plays', ''], attrs: 'data-announcements', rows, empty: 'No announcements.' }) + announce);
}
function salesSection(v: Ext) {
  const f = v.festival, cur = v.currentPrices;
  const sellable = f.counters.filter(c => v.settings.saleCounterKinds.includes(c.kind));
  const open = v.sessions.filter(s => !s.closedAt && sellable.some(c => c.code === s.counter));
  const items: [string, string][] = cur ? cur.items.map(i => [i.code, `${i.code} · ${i.name} · ${rupees(i.priceMinor)} (${i.counterKind})`]) : [];
  const sell = cur && open.length && f.status === 'live' ? form('/v1/festival/sales', 'festival-sale', hidden('festival', f.id) + hidden('requestKey', key('fsl')) + select('counter', 'Counter', open.map(s => [s.counter, `${s.counter} · ${s.name}`])) +
    select('item', 'Item', items) + input('quantity', 'Quantity', `type="number" min="1" max="${v.settings.maxQuantity}" value="1" required`) + select('mode', 'Payment', paymentModeLabels.filter(([k]) => v.settings.paymentModes.includes(k))), 'Record sale') : `<p class="note" data-sale-state="${!cur ? 'no-prices' : !open.length ? 'no-open-counter' : 'not-live'}">${!cur ? 'No approved price list yet.' : !open.length ? 'No selling counter is open.' : 'The festival is not live.'}</p>`;
  const prices = v.mode === 'reader' ? table({ caption: 'Price lists', head: ['Number', 'Revision', 'Items', 'Status', ''], attrs: 'data-price-lists', rows: v.priceLists.map(p => [e(p.number), String(p.revision),
    p.items.map(i => `${e(i.code)} ${rupees(i.priceMinor)}`).join(', '), `<span data-price-list="${p.revision}:${p.status}">${state(p.status)}</span>`,
    p.status === 'draft' && v.can.approve && p.draftedBy !== v.personId ? form('/v1/festival/prices/decide', 'festival-prices-decide', hidden('priceList', p.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record', true) : '']), empty: 'No price lists.' })
    + (v.can.configure && f.status !== 'closed' && f.status !== 'cancelled' ? form('/v1/festival/prices', 'festival-prices', hidden('festival', f.id) + hidden('requestKey', key('fpl')) +
      textarea('items', 'Items, one per line: CODE|Name|counter kind|price in rupees', `data-rows="prices" required rows="4" placeholder="LADDU|Laddu prasada|prasada|25"`) + `<p class="consequence">Counter kinds: ${saleCounterKindLabels.filter(([k]) => v.settings.saleCounterKinds.includes(k)).map(([k]) => e(k)).join(', ')}. A different person with approval power approves.</p>`, 'Draft price list', true) : '') : '';
  const sales = table({ caption: v.mode === 'reader' ? 'Sales' : 'My sales', head: ['Receipt', 'Counter', 'Items', 'Amount', 'Mode', 'Status', ''], attrs: 'data-sales', rows: v.sales.slice(0, 100).map(s => [e(s.number), e(s.counter),
    s.lines.map(l => `${l.quantity} × ${e(l.name)}`).join(', '), rupees(s.totalMinor), e(s.mode) + (s.paymentRef ? `<br><small>${e(s.paymentRef)}</small>` : ''), `<span data-sale="${e(s.number)}:${s.status}">${state(s.status)}</span>`,
    s.status === 'completed' && (s.by === v.personId || v.can.control) ? form('/v1/festival/sales/void', 'festival-void', hidden('sale', s.id) + input('reason', 'Void reason', 'required minlength="5" maxlength="250"'), 'Request void', true)
    : s.status === 'void-requested' && (v.can.control || v.can.decide) && s.by !== v.personId && s.void?.requestedBy !== v.personId ? form('/v1/festival/sales/void/decide', 'festival-void-decide', hidden('sale', s.id) + select('decision', 'Decision', [['approve', 'Void'], ['reject', 'Keep the sale']]), 'Record', true) : '']), empty: 'No sales yet.' });
  const sessions = table({ caption: 'Counter sessions', head: ['Counter', 'Day', 'Opened', 'Closed', 'Cash', 'UPI (sim)', 'Close', ''], attrs: 'data-counter-sessions', rows: v.sessions.filter(s => sellable.some(c => c.code === s.counter)).map(s => [e(s.counter), e(s.day), e(ist(s.openedAt)), s.closedAt ? e(ist(s.closedAt)) : chip('Open', 'warn'),
    s.totals ? rupees(s.totals.cashMinor) : '—', s.totals ? rupees(s.totals.upiMinor) : '—',
    s.close ? `<span data-close="${e(s.counter)}:${s.close.status}:${s.close.varianceMinor}">${state(s.close.status)} ${s.close.varianceMinor ? '(' + rupees(s.close.varianceMinor) + ')' : ''}</span>` : '—',
    !s.close && s.totals && (v.can.control || s.closedAt) ? form('/v1/festival/counter-closes', 'festival-close', hidden('festival', f.id) + hidden('counter', s.counter) + hidden('openedAt', s.openedAt) + hidden('requestKey', key('fcc')) +
      input('declaredCash', 'Cash counted (₹)', 'required inputmode="decimal" pattern="\\d{1,9}(\\.\\d{1,2})?"'), s.closedAt ? 'Declare cash' : 'Close counter and declare', true)
    : s.close?.status === 'variance-pending' && v.can.control && s.close.declaredBy !== v.personId ? form('/v1/festival/counter-closes/accept', 'festival-close-accept', hidden('close', s.close.id) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Accept difference', true) : '']), empty: 'No counter sessions yet.' });
  const journal = v.mode === 'reader' && v.journal.length ? table({ caption: 'Festival journal (demo chart of accounts)', head: ['Posted', 'Kind', 'Debit', 'Credit', 'Amount'], attrs: 'data-festival-journal', rows: v.journal.slice(-50).map(j => [e(ist(j.postedAt)), e(j.kind),
    e(j.lines[0].account), e(j.lines[1].account), rupees(j.totalMinor)]), empty: '' }) : '';
  return section('Counter sales', prices + sell + sessions + sales + journal);
}
function feedsSection(v: Ext) {
  if (v.mode !== 'reader') return '';
  const f = v.festival;
  const rows = v.feeds.map(d => [e(d.code), e(d.zone), `<span data-feed="${e(d.code)}:${d.status}:${d.stale ? 'stale' : 'fresh'}">${state(d.status)} ${d.stale ? chip('Stale', 'warn') : chip('Reporting', 'ok')}</span>`,
    `<span data-feed-occupancy="${e(d.code)}:${d.occupancy}">${d.occupancy}</span>`, `${d.entries} in · ${d.exits} out · ${d.readings} readings`, `<span data-feed-gaps="${e(d.code)}:${d.gaps}">${d.gaps}</span>`, d.lastReadingAt ? e(ist(d.lastReadingAt)) : '—',
    d.status === 'active' && v.can.control ? form('/v1/festival/feeds/revoke', 'festival-feed-revoke', hidden('feed', d.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Revoke', true) : '']);
  const register = v.can.control && (f.status === 'approved' || f.status === 'live') ? `<form data-feed-register action="/v1/festival/feeds" method="post">${hidden('festival', f.id)}${input('code', 'Feed code', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"')}${
    select('zone', 'Zone', f.zones.map(z => [z.code, `${z.code} · ${z.name}`]))}<button type="submit" class="btn-secondary">Register gate counter feed</button><p role="alert" data-form-error></p><output data-feed-key hidden></output></form>
    <p class="consequence">The device key is shown once here and stored only as a hash. Devices post readings to /v1/festival/feed/readings with it (development: dev/festival-feed-sim.ts).</p>` : '';
  return section('Attendance feeds', table({ caption: 'Gate counter feeds', head: ['Feed', 'Zone', 'State', 'Occupancy', 'Totals', 'Gaps', 'Last reading', ''], attrs: 'data-feeds', rows, empty: 'No feeds registered.' }) + register);
}
function calendarSection(v: Ext, p: Plan) {
  const f = v.festival;
  const detected = p.detected && !p.detected.recorded ? `<p class="note" data-calendar-detected="${p.detected.findings.length}">${p.detected.findings.map(x => e(x.note)).join(' ')}</p>` : '';
  const scan = (p.can.configure || p.can.control) && ['draft', 'pending', 'approved'].includes(f.status) ? form('/v1/festival/calendar/scan', 'festival-calendar-scan', hidden('festival', f.id), 'Check calendar changes', true) : '';
  const rows = p.reviews.map(r => [e(r.number), `<span data-calendar-review="${e(r.number)}:${r.status}">${state(r.status)}</span>`, r.to ? `${e(r.from?.sourceNumber ?? '—')} → ${e(r.to.sourceNumber)}` : e(r.from?.sourceNumber ?? '—'),
    r.findings.map(x => `<span data-finding="${e(x.kind)}">${e(x.note)}</span>`).join('<br>'), r.resolution ? `${e(r.resolution.action)}${r.resolution.shiftDays ? ` (${r.resolution.shiftDays > 0 ? '+' : ''}${r.resolution.shiftDays} days)` : ''} · ${e(r.resolution.by)}` : '—',
    r.status === 'open' && p.can.configure ? form('/v1/festival/calendar/resolve', 'festival-calendar-resolve', hidden('review', r.id) + hidden('version', String(f.version)) + select('action', 'Decision', [['realign', 'Realign the plan to the calendar'], ['keep', 'Keep the plan as it is']]) +
      input('shiftDays', 'Move by (days, for realign)', `type="number" min="-${p.settings.maxRealignDays}" max="${p.settings.maxRealignDays}" value="${r.suggestedShiftDays ?? ''}"`) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision', true)
    : r.status === 'awaiting-confirmation' && p.can.approve && r.resolution?.by !== p.personId ? form('/v1/festival/calendar/confirm', 'festival-calendar-confirm', hidden('review', r.id) + select('decision', 'Decision', [['approve', 'Confirm keeping the plan'], ['reject', 'Return for realignment']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record', true) : '']);
  const ref = f.calendarRef ? `<p>Dated from ${e(f.calendarRef.sourceNumber)} (${e(f.calendarRef.kind)}, edition ${e(f.calendarRef.edition)}), entry ${e(f.calendarRef.entryRef)}${f.calendarRef.festival ? ' · ' + e(f.calendarRef.festival) : ''}.</p>` : '<p>This plan is not linked to a calendar entry.</p>';
  return section('Calendar changes', ref + detected + table({ caption: 'Calendar reviews', head: ['Number', 'Status', 'Calendar', 'Findings', 'Decision', ''], attrs: 'data-calendar-reviews', rows, empty: 'No calendar changes recorded.' }) + scan);
}
function forecastSection(v: Ext, p: Plan) {
  const f = v.festival, cur = p.current;
  const rows = cur ? cur.rows.map(r => {
    const acc = p.accuracy?.rows.find(a => a.day === r.day && a.zone === r.zone);
    return [e(r.day), e(r.zone), String(r.capacity), `<span data-forecast="${e(r.day)}:${e(r.zone)}:${r.expectedPeak}:${r.basis}">${r.expectedPeak}</span>`, `${r.percent}% ${r.level === 'red' ? chip('Red', 'danger') : r.level === 'amber' ? chip('Amber', 'warn') : chip('Normal', 'ok')}`,
      r.basis === 'history' ? `${r.samples} earlier festival(s)` : chip('No history: default share', 'neutral'), r.recommendedPerHour === null ? '—' : String(r.recommendedPerHour), String(r.recommendedMarshals),
      acc?.actual === null || !acc ? '—' : `<span data-forecast-actual="${e(r.zone)}:${acc.actual}">${acc.actual} (${acc.errorPercent! > 0 ? '+' : ''}${acc.errorPercent}%)</span>`];
  }) : [];
  const prepare = (p.can.configure || p.can.control) && f.status !== 'closed' && f.status !== 'cancelled' ? form('/v1/festival/forecasts', 'festival-forecast', hidden('festival', f.id) + hidden('requestKey', key('ffc')) + input('note', 'Note (optional)', 'maxlength="250"'), cur ? 'Prepare a new forecast' : 'Prepare forecast', true) : '';
  return section('Demand forecast', (cur ? `<p data-forecast-current="${e(cur.number)}:${cur.revision}">Forecast ${e(cur.number)} revision ${cur.revision} · ${e(cur.method)} · from ${cur.history.length} earlier festival(s) · checksum ${e(cur.inputsChecksum.slice(0, 12))}${p.accuracy?.meanAbsErrorPercent != null ? ` · mean absolute error ${p.accuracy.meanAbsErrorPercent}%` : ''}</p>` : '<p>No forecast yet.</p>') +
    (rows.length ? table({ caption: 'Expected peak by day and zone', head: ['Day', 'Zone', 'Capacity', 'Expected peak', 'Level', 'Basis', 'Gate per hour', 'Marshals', 'Actual'], attrs: 'data-forecast-rows', rows, empty: '' }) : '') + prepare);
}
function referralSection(v: Ext, p: Plan) {
  const f = v.festival;
  const rows = p.referrals.map(r => [e(r.number), e(r.incidentNumber), e(label(agencyLabels, r.agency)), `<span data-referral="${e(r.number)}:${r.status}${r.overdue ? ':overdue' : ''}">${state(r.status)}${r.overdue ? ' ' + chip('Acknowledgement overdue', 'danger') : ''}</span>`,
    r.ref ? e(r.ref) : r.lastError ? e(r.lastError) : '—', r.outcome ? e(label(referralOutcomeLabels, r.outcome.code)) : '—',
    !p.can.control ? '' : r.status === 'failed' ? form('/v1/festival/referrals/retry', 'festival-referral-retry', hidden('referral', r.id), 'Send again', true) + form('/v1/festival/referrals/acknowledge', 'festival-referral-ack', hidden('referral', r.id) + input('reference', 'Agency reference (phone hand-off)', 'required minlength="3" maxlength="60"'), 'Record acknowledgement', true)
      : r.status === 'sent' ? (p.can.simulator ? form('/v1/festival/referrals/simulate-ack', 'festival-referral-sim', hidden('referral', r.id), 'Simulate agency acknowledgement', true) : '') + form('/v1/festival/referrals/acknowledge', 'festival-referral-ack', hidden('referral', r.id) + input('reference', 'Agency reference', 'required minlength="3" maxlength="60"'), 'Record acknowledgement', true)
      : r.status === 'acknowledged' ? form('/v1/festival/referrals/outcome', 'festival-referral-outcome', hidden('referral', r.id) + select('outcome', 'Outcome', referralOutcomeLabels) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Close referral', true) : '']);
  const refer = p.can.control && f.status === 'live' && p.incidents.length ? form('/v1/festival/referrals', 'festival-referral', hidden('requestKey', key('frf')) + select('incident', 'Incident', p.incidents.map(i => [i.id, `${i.number} · ${i.category} · ${i.severity}${i.zone ? ' · ' + i.zone : ''}`])) +
    select('agency', 'Agency', agencyLabels.filter(([k]) => p.settings.referralAgencies.includes(k))) + select('ageBand', 'Age band', ageBandLabels, 'unknown') + input('summary', 'What the agency needs to know (no names or phone numbers)', 'required minlength="5" maxlength="200"') +
    '<p class="consequence">Sent through the agency referral simulator; no live agency system is connected.</p>', 'Refer to agency', true) : '';
  return section('Referrals to agencies', table({ caption: 'Referrals', head: ['Number', 'Incident', 'Agency', 'Status', 'Reference', 'Outcome', ''], attrs: 'data-referrals', rows, empty: 'No referrals.' }) + refer);
}
function trail(events: Ext['events']) {
  if (!events) return '';
  return section('Audit trail', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-extension-events',
    rows: events.filter(x => !x.action.endsWith('.read')).slice(-80).map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`, `${e(x.outcome)}${x.reason ? ' · ' + e(x.reason) : ''}`]), empty: 'No events.' }));
}
export async function festivalExtensionsPage(h: H, session: string, id: string): Promise<{ main: Panel; scripts?: string[] } | null> {
  let v: Ext;
  try { v = await h.festivalExtensions.overview(session, id); } catch (error) { if (error instanceof AccessError && error.status === 404) return null; throw error; }
  const p = v.mode === 'reader' ? await h.festivalPlanning.overview(session, id) : null;
  const f = v.festival;
  const body = `<p class="note">Messages to devotees, announcements, counter sales and outside feeds for this festival (<span data-festival-status="${e(f.status)}">${e(({ draft: 'draft', pending: 'awaiting approval', approved: 'approved', live: 'live now', closed: 'closed', cancelled: 'cancelled' } as Record<string, string>)[f.status] ?? f.status)}</span>). In this test setup nothing reaches a real SMS, speaker, payment or agency system.</p>` +
    ruleNote(v) + noticesSection(v) + paSection(v) + salesSection(v) + feedsSection(v) + (p ? calendarSection(v, p) + forecastSection(v, p) + referralSection(v, p) : '') + trail(p ? [...(v.events ?? []), ...(p.events ?? [])].sort((a, b) => a.seq - b.seq).filter((x, i, all) => i === 0 || all[i - 1].seq !== x.seq) : v.events);
  return { main: drawer({ id: 'page-title', title: 'Festival extras: ' + f.name, subtitle: `${v.temple.name} · ${datesLabel(f)}`, close: festivalUrl(f.id), back: festivalUrl(f.id), backLabel: 'Festival', body }), scripts: ['/staff/festival-feed.js'] };
}

// ---- Ministry: counts per temple in scope (no text, names or numbers) and the FV rules. ----
export async function festivalExtensionsMinistryPage(h: H, session: string, query: URLSearchParams): Promise<{ main: Panel }> {
  const view = await h.festivalOps.ministryView(session);
  const figures = await Promise.all(view.rows.map(async r => ({ temple: r.temple, ...(await ministryExtensionFigures(h.festival.ctx.store, r.temple.id)) })));
  const rows = figures.map(r => [e(r.temple.name), e(districtName(r.temple.jurisdiction ?? '')), `<span data-ministry-ext="${e(r.temple.registryCode ?? r.temple.id)}:${r.broadcasts}:${r.sales}:${r.openCalendarReviews}:${Object.values(r.referrals).reduce((n, x) => n + x, 0)}">${r.broadcasts} (${r.devoteeMessages} SMS)</span>`,
    `${Object.entries(r.announcements).map(([k, n]) => `${n} ${e(k)}`).join(', ') || '0'} (${r.emergencyAnnouncements} emergency)`, `${r.sales} · ${rupees(r.salesMinor)} · ${r.voids} void(s) · ${r.variances} variance(s)`,
    `${r.feeds} feed(s), ${r.feedGaps} gap(s)`, String(r.openCalendarReviews), Object.entries(r.referrals).map(([k, n]) => `${n} ${e(label(agencyLabels, k))}`).join(', ') || '0', String(r.referralsUnacknowledged)]);
  let rules = '';
  try {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'FV' as never });
    rules = section(`Rules FV-1 to FV-7 · ${e(districtName(rv.scope.jurisdiction))}`, `<p class="note">Each value is an engineering proposal until the department decides it. A Ministry operator proposes a version, a different reviewer recommends, and a third person records the department's decision with its order reference. This system never decides on the department's behalf.</p>` +
      table({ caption: 'FV rules', head: ['Rule', 'Status', 'Open version', ''], attrs: 'data-fv-rule-status', rows: rv.rules.map(r => [`<strong>${e(r.id)}</strong> ${e(festivalExtensionRules.find(x => x.id === r.id)?.title ?? '')}`,
        `<span data-fv-rule="${e(r.id)}:${r.approved ? 'approved' : 'pending'}">${r.approved ? chip(`Approved v${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture)' : ''}`, 'ok') : chip('Pending departmental decision', 'warn')}</span>`,
        r.open ? `v${r.open.version} ${e(r.open.status)}` : '—',
        !r.open && rv.can.propose ? form('/v1/hospitality/rules/propose', 'fv-rule-propose', hidden('rule', r.id) + hidden('jurisdiction', rv.scope.jurisdiction) + textarea('text', 'Rule text as the department should approve it', 'required minlength="20" maxlength="1200"') + input('reason', 'Why this version', 'required minlength="5" maxlength="250"'), 'Propose', true)
        : r.open?.status === 'proposed' && rv.can.review && r.open.proposedBy !== rv.personId ? form('/v1/hospitality/rules/review', 'fv-rule-review', hidden('version', r.open.id) + select('recommendation', 'Recommendation', [['approve', 'Recommend approval'], ['reject', 'Recommend rejection']]) + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Review', true)
        : r.open?.status === 'reviewed' && rv.can.decide && r.open.proposedBy !== rv.personId && r.open.review?.by !== rv.personId ? form('/v1/hospitality/rules/decide', 'fv-rule-decide', hidden('version', r.open.id) + select('outcome', 'Department decided', [['approved', 'Approved'], ['rejected', 'Rejected']]) +
          input('orderReference', 'Order reference', 'required minlength="3" maxlength="80"') + input('orderDate', 'Order date', 'type="date" required') + input('authority', 'Issuing authority', 'required minlength="3" maxlength="120"') + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Record decision', true) : '']), empty: '' }));
  } catch (error) { if (!(error instanceof AccessError)) throw error; }
  return { main: drawer({ id: 'page-title', title: 'Festival operations oversight', subtitle: `${view.scope.stateScope}${view.scope.jurisdiction ? ' · ' + districtName(view.scope.jurisdiction) : ''} · ${view.today}`, close: '/ministry/festivals', back: '/ministry/festivals', backLabel: 'Festivals',
    body: '<p class="note">Counts only: no notice text, phone numbers, names or referral summaries.</p>' + section('Temples in scope', table({ caption: 'Festival operations by temple', head: ['Temple', 'District', 'Devotee broadcasts', 'Announcements', 'Counter sales', 'Feeds', 'Open calendar reviews', 'Referrals', 'Unacknowledged'],
      attrs: 'data-ministry-extensions', rows, empty: 'No temples in scope.' })) + rules }) };
}
