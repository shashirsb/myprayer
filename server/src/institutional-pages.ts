import { templeIdentifier } from './temple-profile.ts';
// Module 19 screens (Institutional Extensions). Temple: the institutions hub (six capabilities and their state), one page per capability
// (kalyana mantapa, publications and media, religious education, goshala, scholarships, affiliated institutions) and the public cards, each
// with right drawers for every action. Ministry: capability enablement (two Ministry people), read-only aggregates per temple in scope and the
// IN-1 … IN-14 rules (propose, review, record the department's decision). The services authorize every read and action; these pages decide what to show.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { capabilityLabels, institutionalDefaults, institutionalRules, payeeLabels } from './institutional-policy.ts';
import type { Capability } from './institutional-policy.ts';
import { paymentModes } from './institutional-mantapa.ts';
import { levelLabels, weekdayNames } from './institutional-education.ts';
import { feedItems, produceKinds, sourceLabels } from './institutional-goshala.ts';
import { docTypes } from './institutional-scholarships.ts';
import { rightsBasisLabels } from './institutional-content.ts';
import { chip, section, table } from './layout.ts';
import { batch10Scripts, institutionalNoticesUrl, mediaSection } from './batch10-pages.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { RuleSource } from './rituals-policy.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
type H = Pick<HospitalityServices, 'institutional' | 'mantapa' | 'content' | 'education' | 'goshala' | 'scholarships'>;
type Ov = Awaited<ReturnType<H['institutional']['overview']>>;
type RulesView = Awaited<ReturnType<PilotRules['overview']>>;
type Ministry = Awaited<ReturnType<H['institutional']['ministryView']>>;

export const institutionsUrl = '/temple/institutions';
export const instUrl = (b: string, c?: string, query?: Record<string, string>) => institutionsUrl + '/' + b + (c ? '/' + encodeURIComponent(c) : '') + (query ? '?' + new URLSearchParams(query).toString() : '');
export const ministryInstitutionsUrl = '/ministry/institutions';
export const ministryInstitutionTempleUrl = (id: string) => ministryInstitutionsUrl + '/temples/' + encodeURIComponent(id);
export const ministryInstitutionRulesUrl = ministryInstitutionsUrl + '/rules';
export const ministryInstitutionRuleUrl = (id: string, jurisdiction?: string) => ministryInstitutionRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');
export const publicInstitutionsUrl = (code: string) => '/temples/' + encodeURIComponent(code) + '/institutions';

const label = (pairs: readonly (readonly [string, string])[], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const pairs = (p: readonly (readonly [string, string])[]) => p.map(([a, b]) => [a, b] as [string, string]);
const stateChip = (s: string) => s === 'active' ? chip('Active', 'ok') : s === 'suspended' ? chip('Suspended', 'warn') : chip(s === 'not_requested' ? 'Not active' : s.replace('_', ' '), 'neutral');
const statusChip = (s: string) => chip(s.replace(/[_-]/g, ' '), ['active', 'approved', 'cleared', 'confirmed', 'completed', 'open', 'issued', 'published', 'awarded', 'verified'].includes(s) ? 'ok' : ['cancelled', 'rejected', 'withdrawn', 'deceased', 'declined'].includes(s) ? 'danger' : 'warn');
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const rs = (m: number) => rupees(m);
const ruleChip = (s?: RuleSource) => !s || s.state === 'demo-default' ? chip('Demo default (not approved)', 'warn') : s.state === 'approved-synthetic-fixture' ? chip(`Approved synthetic fixture v${s.version} (local only)`, 'neutral') : chip(`Approved v${s.version} · ${s.orderReference ?? ''}`, 'ok');
const rulesNote = (rules: Record<string, RuleSource>, ready: boolean, ids: string[]) => `<details class="note" data-institutional-pending><summary>Rules in effect (${ids.join(', ')}): ${ready ? 'all decided by the department' : 'not all decided by the department; production use is blocked'}</summary><ul>${
  institutionalRules.filter(r => ids.includes(r.id)).map(r => `<li data-rule-state="${e(r.id)}:${e(rules[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${ruleChip(rules[r.id])}<br>${e(r.rule)}</li>`).join('')}</ul></details>`;
const banner = (cap: Capability, state: string) => state === 'active' ? '' : `<p class="note" data-institutional-module="${e(cap)}:${e(state)}">${e(label(capabilityLabels, cap))} is <strong>${e(state === 'not_requested' ? 'not active' : state.replace('_', ' '))}</strong> for this temple: setup can be prepared, but nothing is recorded or published until the Ministry activates it.</p>`;
const dayOf = (iso: string) => new Date(Date.parse(iso) + 19_800_000).toISOString().slice(0, 10);
function trail(events: { seq: number; at: string | Date; action: string; actor: string; outcome: string; reason: string | null }[] | null, attr: string) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: attr,
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events yet.' }));
}
// IN-15 (pre-GCP batch 10): the person's own SMS consent, asked at the counter; unticked means no SMS about this record.
const consentBox = (who: string) => `<label class="check" data-sms-consent><input type="checkbox" name="smsConsent" value="on"> The ${e(who)} agrees to receive SMS about this record (each message has a link to stop them)</label>`;
const link = (href: string, text: string, attrs = '') => `<a data-opens-drawer href="${e(href)}" ${attrs}>${e(text)}</a>`;
const button = (href: string, text: string, attrs = '', secondary = false) => `<a class="button${secondary ? ' btn-secondary' : ''}" data-opens-drawer href="${e(href)}" ${attrs}>${e(text)}</a>`;
const shell = (id: string, title: string, subtitle: string, body: string, actions = '') => drawer({ id, title, subtitle, close: institutionsUrl, back: institutionsUrl, backLabel: 'Institutions', actions, body });
const sideDrawer = (id: string, title: string, subtitle: string, close: string, body: string) => drawer({ id, title, subtitle, close, body });
const cardAction = (kind: string, source: string, ok: boolean) => ok ? button(instUrl('new-card', undefined, { kind, source }), 'Prepare public card', `data-new-card="${e(kind)}"`, true) : '';
const cardsList = (cards: { id: string; number: string; revision: number; status: string; texts: { en?: { title: string } } }[]) => cards.length ? `<ul data-source-cards>${cards.map(c => `<li>${link(instUrl('card', c.id), c.number + ' r' + c.revision, `data-card="${e(c.number)}"`)} ${statusChip(c.status)} ${e(c.texts.en?.title ?? '')}</li>`).join('')}</ul>` : '<p>No public card yet.</p>';

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Hub
function hubPage(v: Ov, templeName: string) {
  const cards = v.capabilities.map(c => `<article class="card" data-capability="${e(c.id)}:${e(c.state)}"><h3>${link(instUrl(c.id), c.label, `data-capability-link="${e(c.id)}"`)}</h3><p>${stateChip(c.state)}</p>`
    + `<p><small>${Object.entries(c.counts).map(([k, n]) => `${n} ${e(k)}`).join(' · ')}</small></p>${c.pending ? `<p><small data-module-pending>${e(c.pending.from)} → ${e(c.pending.to)} proposed; awaiting a second Ministry decision</small></p>` : ''}</article>`).join('');
  const publicLink = `<a href="${e(publicInstitutionsUrl(v.temple.registryCode))}" data-public-page>Public page</a>`;
  return drawer({ id: 'page-title', title: 'Institutional extensions', subtitle: `${templeName} · today ${v.today} · Asia/Kolkata (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: button(instUrl('cards'), 'Public cards', 'data-public-cards') + ' ' + `<a class="button btn-secondary" href="${e(institutionalNoticesUrl)}" data-institutional-notices-link>Notices</a>` + ' ' + publicLink,
    body: '<p class="note">Opt-in capabilities for this temple. Each is switched on by two Ministry people; until then it records nothing and shows nothing publicly. Clinical records of affiliated hospitals stay in their own health systems. Everything on the public page is a public card that a second person approved.</p>'
      + rulesNote(v.sources, v.productionReady, ['IN-12', 'IN-13', 'IN-14']) + `<div class="cards" data-capabilities>${cards}</div>` });
}
export const pagePanels = { hubPage };

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Kalyana mantapa
type MV = Awaited<ReturnType<H['mantapa']['overview']>>;
function mantapaPage(v: MV, name: string) {
  const halls = v.halls.map(h => [`${link(instUrl('hall', h.id), h.name, `data-hall="${e(h.code)}"`)}<br><small>${e(h.number)} · ${e(h.code)}</small>`, String(h.capacity), rs(h.tariffMinor) + (h.pendingTariff ? ` <small>(→ ${rs(h.pendingTariff.amountMinor)} pending)</small>` : ''),
    `<span data-hall-status="${e(h.code)}:${h.status}">${statusChip(h.status)}</span>`]);
  const prg = v.programmes.map(p => [`${link(instUrl('programme', p.id), p.title, `data-programme="${e(p.number)}"`)}<br><small>${e(p.number)} · ${e(label(v.kinds, p.kind))}</small>`, `${e(p.day)} ${e(p.start)}–${e(p.end)}`, e(p.hallCode),
    `<span data-programme-status="${e(p.number)}:${p.status}">${statusChip(p.status)}</span>`, `${rs(p.receivedMinor)} of ${rs(p.tariffMinor)}`]);
  const buttons = (v.can.propose ? button(instUrl('new-hall'), 'Propose a hall', 'data-new-hall') : '') + ' ' + (v.can.book && v.halls.some(h => h.status === 'active') ? button(instUrl('new-programme'), 'Book a programme', 'data-new-programme') : '');
  return drawer({ id: 'page-title', title: 'Kalyana mantapa and programmes', subtitle: `${name} · ${v.from} to ${v.to}`, close: institutionsUrl, back: institutionsUrl, backLabel: 'Institutions', actions: buttons,
    body: banner('mantapa', v.moduleState) + '<p class="note">Halls are approved by an independent administrator. A booking is for one hall, one day and one time window, never overlaps another, and is refused on temple blackout days and festival days. A marriage is never listed publicly.</p>'
      + section('Halls', table({ caption: 'Halls', head: ['Hall', 'Capacity', 'Tariff', 'Status'], numeric: [1, 2], attrs: 'data-halls', rows: halls, empty: 'No halls proposed yet.' }))
      + section('Programmes', table({ caption: 'Programmes', head: ['Programme', 'When', 'Hall', 'Status', 'Received'], numeric: [4], attrs: 'data-programmes', rows: prg, empty: 'No programmes in this window.' })) });
}
function newHallDrawer(v: MV) {
  return sideDrawer('new-hall-title', 'Propose a hall', 'The tariff is approved by a different administrator', instUrl('mantapa'), !v.can.propose ? '<p>Halls are proposed by the executive officer.</p>'
    : form('/v1/institutional/halls', 'hall-propose', hidden('requestKey', key('hall')) + input('code', 'Hall code', 'required maxlength="16" pattern="[A-Za-z0-9-]{2,16}"') + input('name', 'Name', 'required minlength="3" maxlength="80"')
      + input('capacity', 'Seating capacity', 'required inputmode="numeric" pattern="\\d{2,5}"') + input('tariff', 'Tariff per booking (₹)', 'required inputmode="decimal" pattern="\\d{1,9}(\\.\\d{1,2})?"'), 'Propose hall'));
}
type HV = Awaited<ReturnType<H['mantapa']['hall']>>;
function hallDrawer(v: HV) {
  const h = v.hall;
  const decide = (h.status === 'proposed' || h.pendingTariff) ? (v.can.decide ? form('/v1/institutional/halls/decide', 'hall-approve', hidden('hall', h.id) + hidden('decision', 'approve') + input('reason', 'Approval reason', 'minlength="5" maxlength="250" required'), 'Approve')
      + form('/v1/institutional/halls/decide', 'hall-reject', hidden('hall', h.id) + hidden('decision', 'reject') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Reject', true)
    : `<p data-hall-awaiting>${v.can.decideHeld ? 'You proposed this, or your authority does not cover the amount; a different approver decides.' : 'Awaiting a different administrator with authority.'}</p>`) : '';
  const tariff = v.can.tariff ? form('/v1/institutional/halls/tariff', 'hall-tariff', hidden('hall', h.id) + input('tariff', 'New tariff (₹)', 'required inputmode="decimal" pattern="\\d{1,9}(\\.\\d{1,2})?"') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose tariff change') : '';
  return sideDrawer('hall-title', h.name, `${h.number} · ${h.code}`, instUrl('mantapa'), `<dl><dt>Status</dt><dd>${statusChip(h.status)}</dd><dt>Capacity</dt><dd>${h.capacity}</dd><dt>Tariff</dt><dd>${rs(h.tariffMinor)}</dd>${h.pendingTariff ? `<dt>Pending tariff</dt><dd data-pending-tariff>${rs(h.pendingTariff.amountMinor)} proposed by ${e(h.pendingTariff.proposedBy)}</dd>` : ''}</dl>`
    + decide + tariff + section('Tariff history', table({ caption: 'Tariff history', head: ['From', 'Tariff', 'Approved by'], attrs: 'data-tariff-history', rows: h.tariffHistory.map(t => [e(ist(t.from)), rs(t.amountMinor), e(t.by)]), empty: 'Not approved yet.' }))
    + section('Recent programmes', table({ caption: 'Programmes', head: ['Programme', 'Day', 'Status'], rows: v.programmes.slice(0, 10).map(p => [e(p.number), e(p.day), statusChip(p.status)]), empty: 'None.' })) + trail(v.events, 'data-hall-events'));
}
function newProgrammeDrawer(v: MV, hall?: string) {
  const halls = v.halls.filter(h => h.status === 'active');
  return sideDrawer('new-programme-title', 'Book a programme', 'One hall, one day, one time window', instUrl('mantapa'), !v.can.book ? '<p>Bookings are made by the executive officer or a supervisor.</p>' : !halls.length ? '<p>No hall is approved yet.</p>'
    : form('/v1/institutional/programmes', 'programme-book', hidden('requestKey', key('prg')) + select('hall', 'Hall', halls.map(h => [h.id, `${h.name} (${rs(h.tariffMinor)})`]), hall) + select('kind', 'Kind', v.kinds)
      + input('title', 'Title', 'required minlength="3" maxlength="120"') + input('day', 'Day', 'type="date" required') + input('start', 'Start (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d" placeholder="09:00"') + input('end', 'End (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d" placeholder="13:00"')
      + input('guests', 'Expected guests', 'required inputmode="numeric" pattern="\\d{1,5}"') + input('organiserName', 'Organiser or family contact', 'required minlength="3" maxlength="100"')
      + input('organiserPhone', 'Mobile number', 'required inputmode="numeric" pattern="[6-9]\\d{9}"') + consentBox('organiser'), 'Book'));
}
type PV = Awaited<ReturnType<H['mantapa']['programme']>>;
function programmeDrawer(v: PV) {
  const p = v.programme, c = v.can;
  const pay = c.pay ? form('/v1/institutional/programmes/payments', 'programme-payment', hidden('programme', p.id) + select('kind', 'Payment', [['advance', 'Advance'], ['balance', 'Balance']]) + input('amount', 'Amount (₹)', 'required inputmode="decimal"')
    + select('mode', 'Mode', paymentModes.map(m => [m, m])) + input('reference', 'Reference (not for cash)', 'maxlength="64"'), 'Record payment') : '';
  const refund = c.refund ? form('/v1/institutional/programmes/refunds', 'programme-refund', hidden('programme', p.id) + input('amount', 'Refund (₹)', 'required inputmode="decimal"') + select('mode', 'Mode', paymentModes.map(m => [m, m])) + input('reference', 'Reference (not for cash)', 'maxlength="64"'), 'Record refund') : '';
  const resched = c.reschedule ? form('/v1/institutional/programmes/reschedule', 'programme-reschedule', hidden('programme', p.id) + input('day', 'New day', 'type="date" required') + input('start', 'Start', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('end', 'End', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Reschedule', true) : '';
  const cancel = c.cancel ? form('/v1/institutional/programmes/cancel', 'programme-cancel', hidden('programme', p.id) + `<p data-refund-if-cancelled>If cancelled today the refund due is ${rs(v.refundIfCancelledMinor)}.</p>` + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Cancel programme', true) : '';
  const complete = c.complete ? form('/v1/institutional/programmes/complete', 'programme-complete', hidden('programme', p.id) + input('note', 'Note', 'maxlength="250"'), 'Mark as held') : '';
  const cards = p.kind === 'marriage' ? '<p data-marriage-private>A marriage is never listed publicly.</p>' : cardsList(v.cards) + cardAction('programme', p.id, c.list);
  return sideDrawer('programme-title', p.title, `${p.number} · ${label(pairs([['marriage', 'Marriage'], ['cultural', 'Cultural programme'], ['discourse', 'Discourse'], ['community', 'Community function']]), p.kind)}`, instUrl('mantapa'),
    `<dl><dt>Status</dt><dd data-programme-state="${p.status}">${statusChip(p.status)}</dd><dt>Hall</dt><dd>${e(p.hallName)}</dd><dt>When</dt><dd>${e(p.day)} ${e(p.start)}–${e(p.end)}</dd><dt>Guests</dt><dd>${p.expectedGuests}</dd>`
    + `<dt>Organiser</dt><dd data-organiser>${e(p.organiser.name)} · ${e(p.organiser.phone)}</dd><dt>Tariff</dt><dd>${rs(p.tariffMinor)}</dd><dt>Advance due</dt><dd>${rs(p.advanceDueMinor)}</dd><dt>Received</dt><dd data-received>${rs(p.receivedMinor)}</dd>`
    + `<dt>Balance</dt><dd>${rs(v.balanceMinor)}</dd>${p.refundDueMinor ? `<dt>Refund due</dt><dd data-refund-due>${rs(p.refundDueMinor)} (paid ${rs(p.refundedMinor)})</dd>` : ''}</dl>`
    + pay + refund + resched + cancel + complete + section('Public card', cards)
    + section('Payments', table({ caption: 'Payments', head: ['Receipt', 'Kind', 'Amount', 'Mode'], numeric: [2], attrs: 'data-payments', rows: p.payments.map(x => [e(x.number), e(x.kind), rs(x.amountMinor), e(x.mode)]), empty: 'None.' })) + historyList(p.history) + trail(v.events, 'data-programme-events'));
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Publications and media
type PubV = Awaited<ReturnType<H['content']['publications']>>;
function publicationsPage(v: PubV, name: string) {
  const rows = v.publications.map(p => [`${link(instUrl('publication', p.id), p.title, `data-publication="${e(p.number)}"`)}<br><small>${e(p.number)} · ${e(label(v.kinds, p.kind))} · ${e(p.language)}</small>`, e(p.author),
    p.media ? `${e(p.media.mime)} · ${Math.round(p.media.sizeBytes / 1024)} KB` : '—', p.rights ? `${e(p.rights.holder)} until ${e(p.rights.expiresOn)}${p.rightsLapsed ? ' ' + chip('lapsed', 'danger') : ''}` : '—',
    `<span data-publication-status="${e(p.number)}:${p.status}">${statusChip(p.status)}</span>`, p.card ? statusChip(p.card) : '—']);
  return drawer({ id: 'page-title', title: 'Publications and permitted media', subtitle: name, close: institutionsUrl, back: institutionsUrl, backLabel: 'Institutions', actions: v.can.create ? button(instUrl('new-publication'), 'Catalogue a publication', 'data-new-publication') : '',
    body: banner('publications', v.moduleState) + '<p class="note">Media is published only with a recorded permission that a different person clears. A file is described by name, type, size and checksum; when uploaded (IN-16) it is kept only in private storage, and the public can download it only from a published card.</p>'
      + section('Catalogue', table({ caption: 'Publications and media', head: ['Title', 'Author', 'File', 'Permission', 'Status', 'Public card'], attrs: 'data-publications', rows, empty: 'Nothing catalogued yet.' })) });
}
function newPublicationDrawer(v: PubV) {
  return sideDrawer('new-publication-title', 'Catalogue a publication', 'Books, periodicals, audio, video, photographs', instUrl('publications'), !v.can.create ? '<p>Publications are catalogued by the executive officer.</p>'
    : form('/v1/institutional/publications', 'publication-create', hidden('requestKey', key('pub')) + select('kind', 'Kind', v.kinds) + select('language', 'Language', v.languages) + input('title', 'Title', 'required minlength="3" maxlength="160"') + input('author', 'Author or source', 'required minlength="2" maxlength="120"')
      + textarea('summary', 'Summary', 'required minlength="10" maxlength="600"') + input('isbn', 'ISBN (optional)', 'maxlength="17"') + '<fieldset><legend>Media file (optional; described, not stored)</legend>' + input('mediaName', 'File name', 'maxlength="120"')
      + select('mediaMime', 'Type', [['', 'No file'], ...v.settings.mediaMimeTypes.map(m => [m, m] as [string, string])]).replace(' required', '') + input('mediaSizeBytes', 'Size (bytes)', 'inputmode="numeric"') + input('mediaSha256', 'SHA-256 (64 hex)', 'pattern="[0-9a-f]{64}" maxlength="64"') + '</fieldset>', 'Catalogue'));
}
type PubD = Awaited<ReturnType<H['content']['publication']>>;
function publicationDrawer(v: PubD) {
  const p = v.publication, c = v.can;
  const rights = c.rights && p.media ? form('/v1/institutional/publications/rights', 'publication-rights', hidden('publication', p.id) + input('holder', 'Rights holder', 'required minlength="3" maxlength="120"') + select('basis', 'Basis', pairs(rightsBasisLabels))
    + input('grantedOn', 'Permission granted on', 'type="date" required') + input('expiresOn', 'Valid until', 'type="date" required') + input('evidenceRef', 'Evidence reference (kept by the temple)', 'required maxlength="64"'), 'Record permission') : '';
  const clear = p.status === 'draft' ? (c.clear ? form('/v1/institutional/publications/clear', 'publication-clear', hidden('publication', p.id) + hidden('decision', 'clear') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Clear for publication')
    + form('/v1/institutional/publications/clear', 'publication-reject', hidden('publication', p.id) + hidden('decision', 'reject') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Reject', true)
    : `<p data-clear-awaiting>${c.clearHeld ? 'You catalogued this or recorded its permission; a different approver clears it.' : 'Awaiting a different administrator.'}</p>`) : '';
  const withdraw = c.withdraw ? form('/v1/institutional/publications/withdraw', 'publication-withdraw', hidden('publication', p.id) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Withdraw', true) : '';
  return sideDrawer('publication-title', p.title, `${p.number} · ${p.kind} · ${p.language}`, instUrl('publications'), `<dl><dt>Status</dt><dd>${statusChip(p.status)}</dd><dt>Author</dt><dd>${e(p.author)}</dd><dt>Summary</dt><dd>${e(p.summary)}</dd>`
    + (p.media ? `<dt>File</dt><dd>${e(p.media.name)} · ${e(p.media.mime)} · ${p.media.sizeBytes} bytes<br><small>${e(p.media.sha256)}</small></dd>` : '') + (p.rights ? `<dt>Permission</dt><dd data-rights>${e(p.rights.holder)} · ${e(label(rightsBasisLabels, p.rights.basis))} · until ${e(p.rights.expiresOn)}</dd>` : '') + '</dl>'
    + rights + clear + withdraw + mediaSection(p, { upload: c.rights }, v.settings) + section('Public card', cardsList(v.cards) + cardAction('publication', p.id, c.draftCard)) + trail(v.events, 'data-publication-events'));
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Religious education
type EV = Awaited<ReturnType<H['education']['overview']>>;
function educationPage(v: EV, name: string) {
  const rows = v.courses.map(c => [`${link(instUrl('course', c.id), c.title, `data-course="${e(c.code)}"`)}<br><small>${e(c.number)} · ${e(c.code)}</small>`, `${e(label(pairs(levelLabels), c.level))} · ${e(c.language)}`, `${e(c.teacherName)}`,
    c.schedule.map(s => `${weekdayNames[s.weekday].slice(0, 3)} ${e(s.start)}`).join(', '), `${c.enrolled} of ${c.capacity}`, `<span data-course-status="${e(c.code)}:${c.status}">${statusChip(c.status)}</span>`]);
  return drawer({ id: 'page-title', title: 'Religious education', subtitle: name, close: institutionsUrl, back: institutionsUrl, backLabel: 'Institutions', actions: v.can.create ? button(instUrl('new-course'), 'New course', 'data-new-course') : '',
    body: banner('education', v.moduleState) + '<p class="note">Teachers record attendance for each class day; a certificate is computed from that record and approved by someone who recorded none of it. Children need a guardian; student details are erased after the retention period.</p>'
      + section('Courses', table({ caption: 'Courses', head: ['Course', 'Level', 'Teacher', 'Schedule', 'Enrolled', 'Status'], attrs: 'data-courses', rows, empty: 'No courses yet.' })) });
}
function newCourseDrawer(v: EV) {
  return sideDrawer('new-course-title', 'New course', 'Created as a draft; open it to enrol', instUrl('education'), !v.can.create ? '<p>Courses are created by the executive officer.</p>'
    : form('/v1/institutional/courses', 'course-create', hidden('requestKey', key('crs')) + input('code', 'Course code', 'required maxlength="24"') + input('title', 'Title', 'required minlength="3" maxlength="120"') + select('language', 'Language', pairs([['kn', 'Kannada'], ['en', 'English'], ['sa', 'Sanskrit']]))
      + select('level', 'Level', pairs(levelLabels)) + input('teacherName', 'Teacher', 'required minlength="3" maxlength="100"') + input('teacherPersonId', 'Teacher\'s staff login id (optional: binds attendance to them)', 'maxlength="80"')
      + input('startDay', 'First day', 'type="date" required') + input('endDay', 'Last day', 'type="date" required') + select('weekday', 'Class day', weekdayNames.map((n, i) => [String(i), n])) + input('start', 'From (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"')
      + input('end', 'To (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('capacity', `Batch size (up to ${v.settings.maxBatchSize})`, 'required inputmode="numeric"') + input('minAge', `Minimum age (not below ${v.settings.educationMinAge})`, 'inputmode="numeric"'), 'Create course'));
}
type CV = Awaited<ReturnType<H['education']['course']>>;
function courseDrawer(v: CV) {
  const c = v.course, k = v.can;
  const status = k.status ? (c.status === 'draft' ? form('/v1/institutional/courses/status', 'course-open', hidden('course', c.id) + hidden('status', 'open'), 'Open for enrolment') : c.status === 'open'
    ? form('/v1/institutional/courses/status', 'course-close', hidden('course', c.id) + hidden('status', 'closed') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Close course', true) : '') : '';
  const enrol = k.enrol ? form('/v1/institutional/enrolments', 'course-enrol', hidden('requestKey', key('enr')) + hidden('course', c.id) + input('studentName', 'Student name', 'required minlength="3" maxlength="100"') + input('dob', 'Date of birth', 'type="date" required')
    + input('guardianName', `Guardian (needed under ${v.settings.guardianBelowAge})`, 'maxlength="100"') + input('guardianPhone', 'Guardian mobile', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + consentBox('guardian'), 'Enrol') : '';
  const live = v.roster.filter(r => r.status === 'enrolled');
  const attend = k.attend && live.length ? form('/v1/institutional/attendance', 'course-attendance', hidden('course', c.id) + input('day', 'Class day', 'type="date" required') + live.map(r => select('marks.' + r.id, r.student.name, [['present', 'Present'], ['absent', 'Absent']])).join('')
    + input('reason', 'Reason (only to correct a recorded day)', 'maxlength="250"'), 'Record attendance') : '';
  const roster = table({ caption: 'Roster', head: ['Student', 'Status', 'Attendance', 'Certificate', ''], attrs: 'data-roster', rows: v.roster.map(r => [`<span data-student="${e(r.number)}">${e(r.student.name)}</span><br><small>${e(r.number)}${r.student.guardianName ? ' · guardian ' + e(r.student.guardianName) : ''}</small>`, statusChip(r.status),
    `${r.attendance.present} of ${r.attendance.total} (${r.attendance.percent}%)`, r.certificate ? `<span data-certificate="${e(r.number)}:${r.certificate.status}">${statusChip(r.certificate.status)} ${e(r.certificate.number)}</span>` : '—',
    [r.status === 'enrolled' && !r.certificate && k.propose ? form('/v1/institutional/certificates', 'certificate-propose', hidden('enrolment', r.id), 'Propose certificate', true) : '',
      r.certificate?.status === 'proposed' && k.certify ? form('/v1/institutional/certificates/decide', 'certificate-approve', hidden('enrolment', r.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Approve certificate')
        + form('/v1/institutional/certificates/decide', 'certificate-reject', hidden('enrolment', r.id) + hidden('decision', 'reject') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Reject', true) : ''].join('')]), empty: 'Nobody enrolled yet.' });
  return sideDrawer('course-title', c.title, `${c.number} · ${c.code}`, instUrl('education'), `<dl><dt>Status</dt><dd>${statusChip(c.status)}</dd><dt>Teacher</dt><dd>${e(c.teacherName)}</dd><dt>Dates</dt><dd>${e(c.startDay)} to ${e(c.endDay)}</dd><dt>Batch</dt><dd>${live.length} of ${c.capacity}</dd></dl>`
    + status + enrol + attend + section('Roster', roster) + section('Class days', table({ caption: 'Sessions', head: ['Day', 'Present', 'Marked', 'Recorded by'], attrs: 'data-sessions', rows: v.sessions.map(s => [e(s.day), String(s.present), String(s.marked), e(s.recordedBy)]), empty: 'None recorded.' }))
    + section('Public card', cardsList(v.cards) + cardAction('course', c.id, k.draftCard)) + trail(v.events, 'data-course-events'));
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Goshala
type GV = Awaited<ReturnType<H['goshala']['overview']>>;
function goshalaPage(v: GV, name: string) {
  const animals = v.animals.map(a => [`${link(instUrl('animal', a.id), a.tag, `data-animal="${e(a.tag)}"`)}<br><small>${e(a.number)}${a.name ? ' · ' + e(a.name) : ''}</small>`, e(label(pairs(v.species), a.species)) + ' · ' + a.sex, e(a.shed),
    `<span data-animal-status="${e(a.tag)}:${a.status}">${statusChip(a.status)}</span>${a.pendingEvent ? ' ' + chip('confirmation pending', 'warn') : ''}`]);
  const actions = (v.can.register ? button(instUrl('new-animal'), 'Register an animal', 'data-new-animal') + ' ' : '') + (v.can.operate ? button(instUrl('feed'), 'Feed and produce', 'data-goshala-feed', true) + ' ' : '') + (v.can.sponsor ? button(instUrl('sponsor'), 'Record sponsorship', 'data-goshala-sponsor', true) : '');
  return drawer({ id: 'page-title', title: 'Goshala', subtitle: name, close: institutionsUrl, back: institutionsUrl, backLabel: 'Institutions', actions,
    body: banner('goshala', v.moduleState) + '<p class="note">Animals are registered by tag. A death or transfer is confirmed by a different person. Veterinary and clinical details are not kept here: only an external reference to the veterinary record.</p>'
      + (v.feedGaps.length ? `<p class="note" data-feed-gaps="${v.feedGaps.length}">Missing feed logs: ${v.feedGaps.slice(0, 8).map(g => e(g.shed + ' ' + g.day)).join(', ')}</p>` : '')
      + section('Animals', table({ caption: 'Animals', head: ['Tag', 'Species', 'Shed', 'Status'], attrs: 'data-animals', rows: animals, empty: 'No animals registered yet.' }))
      + section('Feed (last 7 days)', table({ caption: 'Feed', head: ['Day', 'Shed', 'Item', 'Kg'], numeric: [3], attrs: 'data-feed', rows: v.feed.slice(0, 40).map(f => [e(f.day), e(f.shed), e(label(feedItems, f.item)), String(f.quantityKg)]), empty: 'No feed logged.' }))
      + section('Produce (last 7 days)', table({ caption: 'Produce', head: ['Day', 'Shed', 'Kind', 'Quantity'], numeric: [3], attrs: 'data-produce', rows: v.produce.slice(0, 40).map(f => [e(f.day), e(f.shed), e(f.kind), `${f.quantity} ${e(f.unit)}`]), empty: 'No produce logged.' }))
      + section('Sponsorships', table({ caption: 'Sponsorships', head: ['Receipt', 'Sponsor', 'For', 'Amount', 'Until'], numeric: [3], attrs: 'data-sponsorships', rows: v.sponsorships.map(s => [e(s.number), e(s.sponsor.name), s.animalTag ? e(s.animalTag) : 'The goshala', rs(s.amountMinor), e(s.to)]), empty: 'None recorded.' })) });
}
function newAnimalDrawer(v: GV) {
  return sideDrawer('new-animal-title', 'Register an animal', 'Tag, species and shed', instUrl('goshala'), !v.can.register ? '<p>Animals are registered by the executive officer or a supervisor.</p>'
    : form('/v1/institutional/animals', 'animal-register', hidden('requestKey', key('ani')) + input('tag', 'Tag', 'required maxlength="20"') + select('species', 'Species', v.species) + select('sex', 'Sex', [['female', 'Female'], ['male', 'Male']]) + select('source', 'Source', pairs(sourceLabels))
      + input('arrivedOn', 'Arrived or born on', 'type="date" required') + input('shed', 'Shed', 'required maxlength="12"') + input('name', 'Name (optional)', 'maxlength="40"') + input('vetRef', 'Veterinary record reference (optional, external)', 'maxlength="40"'), 'Register'));
}
function feedDrawer(v: GV) {
  return sideDrawer('goshala-feed-title', 'Feed and produce', 'Daily logs by shed', instUrl('goshala'), !v.can.operate ? '<p>Logs are recorded by the module supervisor.</p>'
    : form('/v1/institutional/feed', 'feed-log', input('shed', 'Shed', 'required maxlength="12"') + input('day', 'Day', 'type="date" required') + select('item', 'Feed', pairs(feedItems)) + input('quantityKg', 'Quantity (kg)', 'required inputmode="decimal"'), 'Log feed')
      + form('/v1/institutional/produce', 'produce-log', input('shed', 'Shed', 'required maxlength="12"') + input('day', 'Day', 'type="date" required') + select('kind', 'Produce', pairs(produceKinds)) + input('quantity', 'Quantity', 'required inputmode="decimal"'), 'Log produce', true));
}
function sponsorDrawer(v: GV) {
  const animals = v.animals.filter(a => a.status === 'active');
  return sideDrawer('goshala-sponsor-title', 'Record a sponsorship', 'Receipt and journal entry; masked afterwards', instUrl('goshala'), !v.can.sponsor ? '<p>Sponsorships are recorded by the accountant.</p>'
    : form('/v1/institutional/sponsorships', 'sponsorship-record', hidden('requestKey', key('spn')) + input('sponsorName', 'Sponsor', 'required minlength="3" maxlength="100"') + input('sponsorPhone', 'Mobile', 'required inputmode="numeric" pattern="[6-9]\\d{9}"')
      + select('animal', 'For', [['', 'The goshala'], ...animals.map(a => [a.id, a.tag] as [string, string])]).replace(' required', '') + input('amount', `Amount (₹, at least ${rs(v.settings.sponsorMinMinor)})`, 'required inputmode="decimal"') + select('mode', 'Mode', v.sponsorModes)
      + input('reference', 'Reference (not for cash)', 'maxlength="64"') + input('months', 'Months', 'inputmode="numeric"'), 'Record sponsorship'));
}
type AV = Awaited<ReturnType<H['goshala']['animal']>>;
function animalDrawer(v: AV) {
  const a = v.animal, c = v.can, pend = a.events.find(x => x.status === 'recorded');
  const ev = c.event ? form('/v1/institutional/animals/events', 'animal-event', hidden('animal', a.id) + select('type', 'Event', [['move', 'Move to another shed'], ['transfer-out', 'Transfer out'], ['death', 'Death']]) + input('day', 'Day', 'type="date" required')
    + input('shed', 'New shed (for a move)', 'maxlength="12"') + input('to', 'Destination (for a transfer)', 'maxlength="120"') + input('reason', 'Reason', 'maxlength="250"'), 'Record event') : '';
  const confirm = pend ? (c.confirm ? form('/v1/institutional/animals/confirm', 'animal-confirm', hidden('animal', a.id) + hidden('decision', 'confirm') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Confirm ' + pend.type)
    + form('/v1/institutional/animals/confirm', 'animal-reject', hidden('animal', a.id) + hidden('decision', 'reject') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Reject', true)
    : `<p data-confirm-awaiting>${e(pend.type)} recorded by ${e(pend.by)}; a different person confirms it.</p>`) : '';
  return sideDrawer('animal-title', `Tag ${a.tag}`, `${a.number} · ${a.species}`, instUrl('goshala'), `<dl><dt>Status</dt><dd>${statusChip(a.status)}</dd><dt>Shed</dt><dd>${e(a.shed)}</dd><dt>Source</dt><dd>${e(label(sourceLabels, a.source))} on ${e(a.arrivedOn)}</dd>${a.vetRef ? `<dt>Veterinary record</dt><dd>${e(a.vetRef)} (external)</dd>` : ''}</dl>`
    + ev + confirm + section('Events', table({ caption: 'Events', head: ['Day', 'Event', 'Status', 'By'], attrs: 'data-animal-events', rows: a.events.map(x => [e(x.day), e(x.type) + (x.to ? ' → ' + e(x.to) : x.shed ? ' → ' + e(x.shed) : ''), statusChip(x.status), e(x.by)]), empty: 'None.' }))
    + section('Sponsorships', table({ caption: 'Sponsorships', head: ['Receipt', 'Sponsor', 'Amount'], numeric: [2], rows: v.sponsorships.map(s => [e(s.number), e(s.sponsor.name), rs(s.amountMinor)]), empty: 'None.' })) + trail(v.events, 'data-animal-trail'));
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Scholarships
type SV = Awaited<ReturnType<H['scholarships']['overview']>>;
function scholarshipsPage(v: SV, name: string) {
  const schemes = v.schemes.map(x => [`${link(instUrl('scheme', x.id), x.name, `data-scheme="${e(x.code)}"`)}<br><small>${e(x.number)} · ${e(x.code)}</small>`, `${e(x.windowFrom)} to ${e(x.windowTo)}`, rs(x.budgetMinor), rs(x.committedMinor), rs(x.disbursedMinor),
    `${x.received} · ${x.verified} · ${x.awarded}`, `<span data-scheme-status="${e(x.code)}:${x.status}">${statusChip(x.status)}</span>`]);
  const apps = v.applications.map(a => [`${link(instUrl('application', a.id), a.number, `data-application="${e(a.number)}"`)}<br><small>${e(a.applicant.name)} · ${e(a.className)}</small>`, e(a.schemeCode), `<span data-application-status="${e(a.number)}:${a.status}">${statusChip(a.status)}</span>`,
    a.award ? rs(a.award.amountMinor) : '—', rs(a.disbursedMinor)]);
  return drawer({ id: 'page-title', title: 'Scholarships', subtitle: name, close: institutionsUrl, back: institutionsUrl, backLabel: 'Institutions', actions: v.can.propose ? button(instUrl('new-scheme'), 'Propose a scheme', 'data-new-scheme') : '',
    body: banner('scholarships', v.moduleState) + '<p class="note">A scheme is approved by an administrator whose authority covers its budget. Applications need separate verification unless the policy allows the maker to hold both duties. An independent approver decides the award and disbursements are simulated (no live payment rail).</p>'
      + section('Schemes', table({ caption: 'Schemes', head: ['Scheme', 'Window', 'Budget', 'Committed', 'Disbursed', 'Received · awaiting decision · awarded', 'Status'], numeric: [2, 3, 4], attrs: 'data-schemes', rows: schemes, empty: 'No schemes yet.' }))
      + section('Applications', table({ caption: 'Applications', head: ['Application', 'Scheme', 'Status', 'Awarded', 'Disbursed'], numeric: [3, 4], attrs: 'data-applications', rows: apps, empty: 'No applications yet.' })) });
}
function newSchemeDrawer(v: SV) {
  return sideDrawer('new-scheme-title', 'Propose a scheme', 'Approved by a different administrator', instUrl('scholarships'), !v.can.propose ? '<p>Schemes are proposed by the executive officer.</p>'
    : form('/v1/institutional/schemes', 'scheme-propose', hidden('requestKey', key('sch')) + input('code', 'Scheme code', 'required maxlength="24"') + input('name', 'Name', 'required minlength="3" maxlength="120"') + textarea('description', 'Eligibility and purpose', 'required minlength="10" maxlength="600"')
      + input('classes', 'Eligible classes (comma separated)', 'data-rows="classes" required maxlength="200"') + input('budget', 'Budget (₹)', 'required inputmode="decimal"') + input('maxAward', `Largest award (₹, up to ${rs(v.settings.maxAwardMinor)})`, 'required inputmode="decimal"')
      + input('incomeCeiling', `Family income ceiling (₹ a year, up to ${rs(v.settings.incomeCeilingMinor)})`, 'required inputmode="decimal"') + input('windowFrom', 'Applications open', 'type="date" required') + input('windowTo', 'Applications close', 'type="date" required'), 'Propose scheme'));
}
type SD = Awaited<ReturnType<H['scholarships']['scheme']>>;
function schemeDrawer(v: SD) {
  const x = v.scheme, c = v.can;
  const decide = x.status === 'proposed' ? (c.decide ? form('/v1/institutional/schemes/decide', 'scheme-approve', hidden('scheme', x.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Approve')
    + form('/v1/institutional/schemes/decide', 'scheme-reject', hidden('scheme', x.id) + hidden('decision', 'reject') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Reject', true)
    : `<p data-scheme-awaiting>${c.decideHeld ? 'You proposed this, or your authority does not cover the budget; a different approver decides.' : 'Awaiting a different administrator.'}</p>`) : '';
  const apply = c.apply ? form('/v1/institutional/applications', 'application-create', hidden('requestKey', key('app')) + hidden('scheme', x.id) + input('applicantName', 'Applicant', 'required minlength="3" maxlength="100"') + input('dob', 'Date of birth', 'type="date" required')
    + input('guardianName', 'Guardian (for a minor)', 'maxlength="100"') + input('guardianPhone', 'Guardian mobile', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + consentBox('guardian') + input('school', 'School or college', 'required minlength="3" maxlength="120"')
    + select('className', 'Class', x.classes.map(k => [k, k])) + input('income', 'Family income (₹ a year)', 'required inputmode="decimal"') + [1, 2, 3].map(n => select('docType' + n, 'Document ' + n, [['', n === 3 ? 'None' : 'Choose'], ...pairs(docTypes)]).replace(' required', '') + input('docRef' + n, 'Reference ' + n, 'maxlength="64"')).join(''), 'Record application') : '';
  const close = c.close ? form('/v1/institutional/schemes/close', 'scheme-close', hidden('scheme', x.id) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Close scheme', true) : '';
  return sideDrawer('scheme-title', x.name, `${x.number} · ${x.code}`, instUrl('scholarships'), `<dl><dt>Status</dt><dd>${statusChip(x.status)}</dd><dt>Window</dt><dd>${e(x.windowFrom)} to ${e(x.windowTo)}</dd><dt>Budget</dt><dd>${rs(x.budgetMinor)}</dd><dt>Committed</dt><dd data-committed>${rs(x.committedMinor)}</dd>`
    + `<dt>Remaining</dt><dd data-remaining>${rs(v.remainingMinor)}</dd><dt>Disbursed</dt><dd>${rs(x.disbursedMinor)}</dd><dt>Largest award</dt><dd>${rs(x.maxAwardMinor)}</dd><dt>Income ceiling</dt><dd>${rs(x.incomeCeilingMinor)}</dd><dt>Classes</dt><dd>${x.classes.map(e).join(', ')}</dd></dl>`
    + decide + apply + close + section('Applications', table({ caption: 'Applications', head: ['Application', 'Status'], attrs: 'data-scheme-applications', rows: v.applications.map(a => [link(instUrl('application', a.id), a.number, `data-application="${e(a.number)}"`) + `<br><small>${e(a.applicant.name)}</small>`, statusChip(a.status)]), empty: 'None.' }))
    + section('Public card', cardsList(v.cards) + cardAction('scheme', x.id, c.draftCard)) + trail(v.events, 'data-scheme-events'));
}
type AppV = Awaited<ReturnType<H['scholarships']['application']>>;
function applicationDrawer(v: AppV) {
  const a = v.application, c = v.can, x = v.scheme;
  const verify = c.verify ? form('/v1/institutional/applications/verify', 'application-verify', hidden('application', a.id) + select('outcome', 'Documents', [['verified', 'Verified'], ['rejected', 'Rejected']]) + input('note', 'Note', 'minlength="5" maxlength="250" required'), 'Record verification')
    : a.status === 'received' ? '<p data-verify-awaiting>A different person verifies the documents.</p>' : '';
  const award = a.status === 'verified' || a.status === 'awaiting_approval' ? (c.award ? form('/v1/institutional/applications/award', 'application-award', hidden('application', a.id) + input('amount', `Award (₹, up to ${rs(Math.min(x.maxAwardMinor, v.remainingMinor))})`, 'required inputmode="decimal"')
    + select('payee', 'Pay to', pairs(payeeLabels)) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Award')
    + form('/v1/institutional/applications/award', 'application-decline', hidden('application', a.id) + hidden('decision', 'decline') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Decline', true)
    : `<p data-award-awaiting>${c.awardHeld ? 'You recorded or verified this, or your authority does not cover the amount; another administrator awards it.' : 'Awaiting an administrator.'}</p>`) : '';
  const disburse = c.disburse ? form('/v1/institutional/applications/disburse', 'application-disburse', hidden('application', a.id) + input('amount', `Disburse (₹, up to ${rs((a.award?.amountMinor ?? 0) - a.disbursedMinor)})`, 'required inputmode="decimal"')
    + select('mode', 'Mode', pairs([['bank-transfer', 'Bank transfer (simulated)'], ['cheque', 'Cheque']])) + input('reference', 'Cheque number (not for a transfer)', 'maxlength="64"'), 'Record disbursement') : '';
  return sideDrawer('application-title', a.number, `${a.schemeNumber} · ${a.className}`, instUrl('scheme', a.schemeId), `<dl><dt>Status</dt><dd data-application-state="${a.status}">${statusChip(a.status)}</dd><dt>Applicant</dt><dd>${e(a.applicant.name)}</dd>`
    + (a.applicant.guardianName ? `<dt>Guardian</dt><dd>${e(a.applicant.guardianName)}</dd>` : '') + `<dt>School</dt><dd>${e(a.school)}</dd><dt>Income</dt><dd>${rs(a.incomeMinor)}</dd><dt>Documents</dt><dd>${a.docs.map(d => e(label(pairs(docTypes), d.type)) + ' · ' + e(d.ref)).join('<br>')}</dd>`
    + (a.award ? `<dt>Awarded</dt><dd data-awarded>${rs(a.award.amountMinor)} to ${e(label(pairs(payeeLabels), a.award.payee))} (by ${e(a.award.by)})</dd><dt>Disbursed</dt><dd data-disbursed>${rs(a.disbursedMinor)}</dd>` : '') + '</dl>'
    + (a.verificationSkipped ? '<p>Verification skipped because the maker also holds the verifier role. An independent approver must decide.</p>' : '') + verify + award + disburse + section('Disbursements', table({ caption: 'Disbursements', head: ['Number', 'Amount', 'Mode', 'Reference'], numeric: [1], attrs: 'data-disbursements', rows: a.disbursements.map(d => [e(d.number), rs(d.amountMinor), e(d.mode), e(d.reference) + ' <small>(simulated)</small>']), empty: 'None.' }))
    + historyList(a.history) + trail(v.events, 'data-application-events'));
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Affiliated institutions
type AffV = Awaited<ReturnType<H['content']['affiliates']>>;
function affiliatesPage(v: AffV, name: string) {
  const rows = v.affiliates.map(a => [`${link(instUrl('affiliate', a.id), a.name, `data-affiliate="${e(a.code)}"`)}<br><small>${e(a.number)} · ${e(label(v.kinds, a.kind))} · ${e(label(v.operators, a.operatedBy))}</small>`, e(a.linkUrl),
    a.linkCheck ? `<span data-link-check="${e(a.code)}:${a.linkCheck.result}">${chip(a.linkCheck.result, a.linkCheck.result === 'ok' ? 'ok' : 'danger')}</span>` : '—', a.reviewDue ? `${e(a.reviewDue)}${a.overdue ? ' ' + chip('overdue', 'danger') : ''}` : '—',
    `<span data-affiliate-status="${e(a.code)}:${a.status}">${statusChip(a.status)}</span>`, a.card ? statusChip(a.card) : '—']);
  return drawer({ id: 'page-title', title: 'Affiliated hospitals and charities', subtitle: name, close: institutionsUrl, back: institutionsUrl, backLabel: 'Institutions', actions: v.can.create ? button(instUrl('new-affiliate'), 'Add an institution', 'data-new-affiliate') : '',
    body: banner('affiliates', v.moduleState) + '<p class="note">The public page only links out to the institution\'s own site. Clinical records stay in the designated health system: any clinical field is refused. A different person reviews each record, again every few months.</p>'
      + section('Institutions', table({ caption: 'Affiliated institutions', head: ['Institution', 'Public link', 'Link check', 'Review due', 'Status', 'Public card'], attrs: 'data-affiliates', rows, empty: 'None yet.' })) });
}
function affiliateForm(v: AffV, a?: AffV['affiliates'][number]) {
  return form('/v1/institutional/affiliates', a ? 'affiliate-update' : 'affiliate-create', (a ? hidden('affiliate', a.id) : hidden('requestKey', key('aff')) + input('code', 'Code', 'required maxlength="24"')) + input('name', 'Name', `required minlength="3" maxlength="120" value="${e(a?.name ?? '')}"`)
    + select('kind', 'Kind', v.kinds, a?.kind) + select('operatedBy', 'Operated by', v.operators, a?.operatedBy) + input('registrationRef', 'Registration reference', `maxlength="64" value="${e(a?.registrationRef ?? '')}"`) + input('linkUrl', 'Public link (https)', `required maxlength="300" value="${e(a?.linkUrl ?? '')}"`)
    + input('services', 'Services (non-clinical, comma separated)', `data-rows="services" required maxlength="300" value="${e(a?.services.join(', ') ?? '')}"`) + textarea('summary_kn', 'Summary in Kannada', 'required minlength="10" maxlength="600"', a?.summary.kn) + textarea('summary_en', 'Summary in English', 'required minlength="10" maxlength="600"', a?.summary.en)
    + input('contactPhone', 'Public enquiry number (optional)', `maxlength="20" value="${e(a?.contactPhone ?? '')}"`), a ? 'Save changes (needs review again)' : 'Add institution');
}
function newAffiliateDrawer(v: AffV) { return sideDrawer('new-affiliate-title', 'Add an institution', 'A hospital, dispensary, school or charity', instUrl('affiliates'), v.can.create ? affiliateForm(v) : '<p>Institutions are added by the executive officer.</p>'); }
type AffD = Awaited<ReturnType<H['content']['affiliate']>>;
function affiliateDrawer(v: AffD, all: AffV) {
  const a = v.affiliate, c = v.can, listed = all.affiliates.find(x => x.id === a.id);
  const check = c.check ? form('/v1/institutional/affiliates/check', 'affiliate-check', hidden('affiliate', a.id), 'Check the link (simulated)', true) : '';
  const review = a.status !== 'withdrawn' ? (c.review ? form('/v1/institutional/affiliates/review', 'affiliate-review', hidden('affiliate', a.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Approve record')
    : `<p data-review-awaiting>${c.reviewHeld ? 'You added this; a different approver reviews it.' : 'Awaiting a different administrator.'}</p>`) : '';
  const withdraw = c.withdraw ? form('/v1/institutional/affiliates/withdraw', 'affiliate-withdraw', hidden('affiliate', a.id) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Withdraw', true) : '';
  return sideDrawer('affiliate-title', a.name, `${a.number} · ${a.code}`, instUrl('affiliates'), `<dl><dt>Status</dt><dd>${statusChip(a.status)}</dd><dt>Operated by</dt><dd>${e(a.operatedBy)}</dd><dt>Registration</dt><dd>${e(a.registrationRef ?? '—')}</dd>`
    + `<dt>Link</dt><dd>${e(a.linkUrl)}</dd><dt>Services</dt><dd>${a.services.map(e).join(', ')}</dd><dt>Review due</dt><dd>${e(a.reviewDue ?? '—')}</dd>${a.linkCheck ? `<dt>Last link check</dt><dd>${e(a.linkCheck.result)} · ${e(a.linkCheck.note)}</dd>` : ''}</dl>`
    + check + review + (c.update && listed ? section('Edit', affiliateForm(all, listed)) : '') + withdraw + section('Public card', cardsList(v.cards) + cardAction('affiliate', a.id, c.draftCard)) + trail(v.events, 'data-affiliate-events'));
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Public cards
type CardsV = Awaited<ReturnType<H['institutional']['cards']>>;
function cardsPage(v: CardsV, name: string) {
  const rows = v.cards.map(c => [`${link(instUrl('card', c.id), c.number + ' r' + c.revision, `data-card="${e(c.number)}"`)}<br><small>${e(c.sourceKind)} ${e(c.sourceNumber)}</small>`, e(c.texts.en?.title ?? c.texts.kn?.title ?? ''), `<span data-card-status="${e(c.number)}:${c.status}">${statusChip(c.status)}</span>`,
    e(c.authoredBy), c.withdrawn ? `${e(c.withdrawn.reason)}${c.withdrawn.automatic ? ' (automatic)' : ''}` : '']);
  return drawer({ id: 'page-title', title: 'Public cards', subtitle: name, close: institutionsUrl, back: institutionsUrl, backLabel: 'Institutions',
    body: '<p class="note">The public page shows only published cards. A card is prepared by one person and published by another, in both languages. Changing or withdrawing what it describes withdraws the card until it is approved again.</p>'
      + section('Cards', table({ caption: 'Public cards', head: ['Card', 'Title', 'Status', 'Prepared by', 'Withdrawn'], attrs: 'data-cards', rows, empty: 'No cards yet. Open a programme, publication, course, scheme or institution to prepare one.' })) });
}
function newCardDrawer(v: CardsV, kind: string, source: string) {
  return sideDrawer('new-card-title', 'Prepare a public card', `${kind} · text in both languages`, instUrl('cards'), !v.can.author ? '<p>Cards are prepared by the executive officer.</p>'
    : form('/v1/institutional/cards', 'card-draft', hidden('requestKey', key('crd')) + hidden('source.kind', kind) + hidden('source.id', source) + input('title_kn', 'Title in Kannada', 'required minlength="3" maxlength="120"') + textarea('summary_kn', 'Summary in Kannada', 'required minlength="10" maxlength="600"')
      + input('title_en', 'Title in English', 'required minlength="3" maxlength="120"') + textarea('summary_en', 'Summary in English', 'required minlength="10" maxlength="600"'), 'Prepare card'));
}
function cardDrawer(v: CardsV, id: string) {
  const c = v.cards.find(x => x.id === id);
  if (!c) return null;
  const me = v.personId;
  const publish = c.status === 'draft' ? (v.can.publish && c.authoredBy !== me ? form('/v1/institutional/cards/publish', 'card-publish', hidden('card', c.id), 'Publish') : `<p data-publish-awaiting>${c.authoredBy === me ? 'You prepared this card; a different person publishes it.' : 'Awaiting a person with publishing power.'}</p>`) : '';
  const withdraw = (c.status === 'published' || c.status === 'draft') && v.can.author ? form('/v1/institutional/cards/withdraw', 'card-withdraw', hidden('card', c.id) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Withdraw', true) : '';
  return sideDrawer('card-title', c.number + ' · revision ' + c.revision, `${c.sourceKind} ${c.sourceNumber}`, instUrl('cards'), `<dl><dt>Status</dt><dd>${statusChip(c.status)}</dd><dt>Prepared by</dt><dd>${e(c.authoredBy)}</dd>${c.publishedBy ? `<dt>Published by</dt><dd>${e(c.publishedBy)}</dd>` : ''}${c.withdrawn ? `<dt>Withdrawn</dt><dd data-card-withdrawn>${e(c.withdrawn.reason)}${c.withdrawn.automatic ? ' (automatic)' : ''}</dd>` : ''}</dl>`
    + (['kn', 'en'] as const).map(l => c.texts[l] ? `<h3>${l === 'kn' ? 'Kannada' : 'English'}</h3><p><strong>${e(c.texts[l]!.title)}</strong></p><p>${e(c.texts[l]!.summary)}</p>` : '').join('') + publish + withdraw);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Router
const optional = async <T>(run: () => Promise<T>) => { try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 403)) return null; throw error; } };
const capOfRoute: Record<string, Capability | 'hub' | 'cards'> = { mantapa: 'mantapa', hall: 'mantapa', 'new-hall': 'mantapa', programme: 'mantapa', 'new-programme': 'mantapa', publications: 'publications', publication: 'publications', 'new-publication': 'publications',
  education: 'education', course: 'education', 'new-course': 'education', goshala: 'goshala', animal: 'goshala', 'new-animal': 'goshala', feed: 'goshala', sponsor: 'goshala', scholarships: 'scholarships', scheme: 'scholarships', application: 'scholarships', 'new-scheme': 'scholarships',
  affiliates: 'affiliates', affiliate: 'affiliates', 'new-affiliate': 'affiliates', cards: 'cards', card: 'cards', 'new-card': 'cards' };
export async function institutionalTemplePage(h: H, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  if (!b) return { main: hubPage(await h.institutional.overview(session), name) };
  const cap = capOfRoute[b];
  if (!cap) return null;
  if (cap === 'mantapa') {
    const v = await h.mantapa.overview(session, { from: query.get('from'), to: query.get('to') }), main = mantapaPage(v, name);
    if (b === 'mantapa') return { main };
    if (b === 'new-hall') return { main, drawer: newHallDrawer(v) };
    if (b === 'new-programme') return { main, drawer: newProgrammeDrawer(v, query.get('hall') ?? undefined) };
    if (b === 'hall' && c) { const d = await optional(() => h.mantapa.hall(session, c)); return d ? { main, drawer: hallDrawer(d) } : null; }
    if (b === 'programme' && c) { const d = await optional(() => h.mantapa.programme(session, c)); return d ? { main, drawer: programmeDrawer(d) } : null; }
  }
  if (cap === 'publications') {
    const v = await h.content.publications(session), main = publicationsPage(v, name);
    if (b === 'publications') return { main };
    if (b === 'new-publication') return { main, drawer: newPublicationDrawer(v) };
    if (b === 'publication' && c) { const d = await optional(() => h.content.publication(session, c)); return d ? { main, drawer: publicationDrawer(d), scripts: batch10Scripts } : null; }
  }
  if (cap === 'education') {
    const v = await h.education.overview(session), main = educationPage(v, name);
    if (b === 'education') return { main };
    if (b === 'new-course') return { main, drawer: newCourseDrawer(v) };
    if (b === 'course' && c) { const d = await optional(() => h.education.course(session, c)); return d ? { main, drawer: courseDrawer(d) } : null; }
  }
  if (cap === 'goshala') {
    const v = await h.goshala.overview(session), main = goshalaPage(v, name);
    if (b === 'goshala') return { main };
    if (b === 'new-animal') return { main, drawer: newAnimalDrawer(v) };
    if (b === 'feed') return { main, drawer: feedDrawer(v) };
    if (b === 'sponsor') return { main, drawer: sponsorDrawer(v) };
    if (b === 'animal' && c) { const d = await optional(() => h.goshala.animal(session, c)); return d ? { main, drawer: animalDrawer(d) } : null; }
  }
  if (cap === 'scholarships') {
    const v = await h.scholarships.overview(session), main = scholarshipsPage(v, name);
    if (b === 'scholarships') return { main };
    if (b === 'new-scheme') return { main, drawer: newSchemeDrawer(v) };
    if (b === 'scheme' && c) { const d = await optional(() => h.scholarships.scheme(session, c)); return d ? { main, drawer: schemeDrawer(d) } : null; }
    if (b === 'application' && c) { const d = await optional(() => h.scholarships.application(session, c)); return d ? { main, drawer: applicationDrawer(d) } : null; }
  }
  if (cap === 'affiliates') {
    const v = await h.content.affiliates(session), main = affiliatesPage(v, name);
    if (b === 'affiliates') return { main };
    if (b === 'new-affiliate') return { main, drawer: newAffiliateDrawer(v) };
    if (b === 'affiliate' && c) { const d = await optional(() => h.content.affiliate(session, c)); return d ? { main, drawer: affiliateDrawer(d, v) } : null; }
  }
  if (cap === 'cards') {
    const v = await h.institutional.cards(session), main = cardsPage(v, name);
    if (b === 'cards') return { main };
    if (b === 'new-card') return { main, drawer: newCardDrawer(v, query.get('kind') ?? '', query.get('source') ?? '') };
    if (b === 'card' && c) { const d = cardDrawer(v, c); return d ? { main, drawer: d } : null; }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry: read-only oversight, capability enablement (two Ministry people) and the IN rules.
function ministryPage(v: Ministry) {
  const rows = v.rows.map(r => [`${link(ministryInstitutionTempleUrl(r.temple.id), r.temple.name, `data-ministry-institution="${e(r.temple.id)}"`)}<br><small>${e(r.temple.registryCode)} · ${e(r.temple.jurisdiction)}</small>`,
    ...v.capabilities.map(c => `<span data-ministry-capability="${e(r.temple.id)}:${e(c.id)}:${e(r.modules[c.id as Capability])}">${stateChip(r.modules[c.id as Capability])}</span>`)]);
  const changes = v.canPropose || v.canDecide ? section('Capability enablement (two Ministry people)', table({ caption: 'Capability per temple', head: ['Temple', 'Capability', 'State', 'Change'], attrs: 'data-ministry-institution-modules',
    rows: v.rows.flatMap(r => v.capabilities.map(c => {
      const state = r.modules[c.id as Capability], ch = r.pending[c.id] as { id: string; from: string; to: string; proposedBy: string } | undefined;
      const next = state === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Activate']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'institution-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Approve ' + ch.to)
        : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(ch.proposedBy)}; a different approver with jurisdiction decides</span>`)
        : v.canPropose ? form('/v1/hospitality/module/propose', 'institution-module-propose', hidden('temple', r.temple.id) + hidden('module', c.id) + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '';
      return [e(r.temple.name), e(c.label), stateChip(state), action];
    })), empty: 'No temples in your scope.' })) : '';
  const missing = [...new Set(v.rows.flatMap(r => r.rulesMissing))].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  return drawer({ id: 'page-title', title: 'Temple institutional extensions', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryInstitutionRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}" data-ministry-institution-rules>Rules IN-1 to IN-14</a>`,
    body: '<p class="note">Read only. Which capabilities are active at each temple in your scope, and aggregate counts and amounts. Names, contact details, student and applicant records, texts and clinical information never appear here.</p>'
      + `<p class="note" data-institutional-rules-pending="${missing.length}">Rules without a departmental decision in your scope: ${e(missing.join(', ')) || 'none'}. Production use stays blocked until all are decided.</p>`
      + section('Temples', table({ caption: 'Capabilities by temple', head: ['Temple', ...v.capabilities.map(c => c.label)], attrs: 'data-ministry-institutions', rows, empty: 'No temples in your scope.' })) + changes });
}
type MT = Awaited<ReturnType<H['institutional']['ministryTemple']>>;
function ministryTempleDrawer(t: MT) {
  const f = (obj: Record<string, number>, money: string[] = []) => `<dl>${Object.entries(obj).map(([k, n]) => `<dt>${e(k.replace(/([A-Z])/g, ' $1').toLowerCase())}</dt><dd data-fig="${e(k)}">${money.includes(k) ? rs(n) : n}</dd>`).join('')}</dl>`;
  return drawer({ id: 'ministry-institution-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${t.temple.jurisdiction} · read only`, close: ministryInstitutionsUrl,
    body: section('Kalyana mantapa', f(t.mantapa, ['collectedMinor', 'refundDueMinor'])) + section('Publications and media', f(t.publications)) + section('Religious education', f(t.education)) + section('Goshala', f(t.goshala, ['sponsorshipsMinor']))
      + section('Scholarships', f(t.scholarships, ['budgetMinor', 'committedMinor', 'disbursedMinor'])) + section('Affiliated institutions', f(t.affiliates)) + section('Public cards', f(t.cards)) });
}
type ParamSpec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) => options.length
  ? `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>` : '';
function paramFields(ruleId: string, current: Record<string, unknown>) {
  const rule = institutionalRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, ParamSpec>).map(([k, spec]) => {
    const v = current[k];
    if (spec.type === 'int') return input('parameters.' + k, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,10}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + k, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    return checks('parameters.' + k, spec.label, spec.options!, Array.isArray(v) ? v as string[] : []);
  }).join('');
}
function rulesDrawer(v: RulesView) {
  const rows = v.rules.map(r => {
    const def = institutionalRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(k => `${k}: ${JSON.stringify((institutionalDefaults as unknown as Record<string, unknown>)[k])}`).join('; ');
    return [`${link(ministryInstitutionRuleUrl(r.id, v.scope.jurisdiction), r.id, `data-rule="${e(r.id)}"`)}<br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Institutional rules IN-1 to IN-14', subtitle: `${v.scope.stateScope} · ${v.scope.jurisdiction}`, close: ministryInstitutionsUrl,
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision. This system never decides for the department.</p>'
      + `<form class="filters filters-inline" method="get" action="${ministryInstitutionRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9-]{3,64}"></label><button type="submit" class="btn-secondary">Show district</button></form>`
      + table({ caption: 'Rules', head: ['Rule', 'Proposed value', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-institutional-rules', rows, empty: '' }) });
}
function ruleDrawer(v: RulesView, ruleId: string) {
  const r = v.rules.find(x => x.id === ruleId)!, def = institutionalRules.find(x => x.id === ruleId)!, open = r.open, jur = hidden('jurisdiction', v.scope.jurisdiction);
  const propose = !open && v.can.propose ? section('Propose a version', form('/v1/hospitality/rules/propose', 'rule-propose', hidden('rule', ruleId) + jur + textarea('text', 'Rule text as the department should approve it', 'minlength="20" maxlength="1200" required', def.rule)
    + paramFields(ruleId, institutionalDefaults as unknown as Record<string, unknown>) + input('reason', 'Why this version', 'minlength="5" maxlength="250" required'), 'Propose version')) : '';
  const review = open?.status === 'proposed' && v.can.review ? section('Review', open.proposedBy === v.personId ? '<p>You proposed this version; a different reviewer reviews it.</p>'
    : form('/v1/hospitality/rules/review', 'rule-review', hidden('version', open.id) + select('recommendation', 'Recommendation', [['approve', 'Recommend approval'], ['reject', 'Recommend rejection']]) + input('note', 'Review note', 'minlength="5" maxlength="500" required'), 'Record review')) : '';
  const decide = open?.status === 'reviewed' && v.can.decide ? section('Record the departmental decision', open.proposedBy === v.personId || open.review?.by === v.personId ? '<p>You proposed or reviewed this version; a third person records the decision.</p>'
    : '<p class="note">Enter only a decision the department has actually issued, exactly as in its order.</p>' + form('/v1/hospitality/rules/decide', 'rule-decide', hidden('version', open.id) + select('outcome', 'Department decided', [['approved', 'Approved'], ['rejected', 'Rejected']])
      + input('orderReference', 'Order reference', 'minlength="3" maxlength="80" required') + input('orderDate', 'Order date', 'type="date" required') + input('authority', 'Issuing authority', 'minlength="3" maxlength="120" required') + input('note', 'Note', 'minlength="5" maxlength="500" required'), 'Record decision')) : '';
  const versions = table({ caption: 'Versions', head: ['Version', 'Status', 'Parameters', 'Proposed', 'Review', 'Decision'], attrs: 'data-rule-versions',
    rows: r.versions.map(x => [String(x.version), `<span data-rule-version="${x.version}:${e(x.status)}${x.synthetic ? ':synthetic' : ''}">${e(x.status)}${x.synthetic ? ' (synthetic)' : ''}</span>`, `<small>${e(JSON.stringify(x.parameters))}</small>`, e(x.proposedBy), x.review ? `${e(x.review.by)}: ${e(x.review.recommendation)}` : '—',
      x.decision ? `${e(x.decision.outcome)} · ${e(x.decision.orderReference)} (${e(x.decision.orderDate)}) · ${e(x.decision.authority)} · recorded by ${e(x.decision.by)}` : '—']), empty: 'No versions yet.' });
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministryInstitutionRulesUrl + (v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
export async function institutionalMinistryPage(h: H & { rules: PilotRules }, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  // Registry operators and approvers without an oversight permission reach the rules only.
  const v = await h.institutional.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const main = v ? ministryPage(v) : drawer({ id: 'page-title', title: 'Temple institutional extensions', subtitle: 'Institutional rules', close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryInstitutionRulesUrl}" data-ministry-institution-rules>Rules IN-1 to IN-14</a>`, body: '<p class="note">Your assignment does not include oversight of temple institutions; you can work on the rules.</p>' });
  if (!v && b === 'temples') return null;
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await h.institutional.ministryTemple(session, c)) };
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'IN' });
    if (!c) return { main, drawer: rulesDrawer(rv) };
    if (rv.rules.some(r => r.id === c)) return { main, drawer: ruleDrawer(rv, c) };
  }
  return null;
}
void dayOf;
