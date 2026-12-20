import { ministryCascade } from './ministry-line.ts';
import { aboveLimitWords } from './above-limit.ts';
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
import { callLink, instRoles, more, nameOf, needHelp, noPeople, otherAction, peopleCards, roleWords, serviceGuide, services, stateWords, turnBlock, workBlock, workFor } from './institutional-guide.ts';
import type { People, Who } from './institutional-guide.ts';
import { personCard } from './eticket-path.ts';
import { eoOwnReason } from './eo-own.ts';
import { institutionPageWork, institutionsToday, institutionsHome } from './institutions-board.ts';
import { pageBody, stripDrawerLinks } from './rituals-board.ts';
import { batch10Scripts, institutionalNoticesUrl, mediaSection } from './batch10-pages.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { RuleSource } from './rituals-policy.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel; panel?: Panel; scripts?: string[] } | null;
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
const plainStatus: Record<string, string> = { proposed: 'waiting for approval', requested: 'waiting for advance', draft: 'not sent yet', awaiting_approval: 'waiting for decision', received: 'new', recorded: 'waiting to be confirmed', 'transfer-out': 'transferred out' };
const statusChip = (s: string) => chip(plainStatus[s] ?? s.replace(/[_-]/g, ' '), ['active', 'approved', 'cleared', 'confirmed', 'completed', 'open', 'issued', 'published', 'awarded', 'verified'].includes(s) ? 'ok' : ['cancelled', 'rejected', 'withdrawn', 'deceased', 'declined'].includes(s) ? 'danger' : 'warn');
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const rs = (m: number) => rupees(m);
const ruleChip = (s?: RuleSource) => !s || s.state === 'demo-default' ? chip('Demo default (not approved)', 'warn') : s.state === 'approved-synthetic-fixture' ? chip(`Approved synthetic fixture v${s.version} (local only)`, 'neutral') : chip(`Approved v${s.version} · ${s.orderReference ?? ''}`, 'ok');
const rulesNote = (rules: Record<string, RuleSource>, ready: boolean, ids: string[]) => `<details class="note" data-institutional-pending><summary>Rules in effect (${ids.join(', ')}): ${ready ? 'all decided by the department' : 'not all decided by the department; production use is blocked'}</summary><ul>${
  institutionalRules.filter(r => ids.includes(r.id)).map(r => `<li data-rule-state="${e(r.id)}:${e(rules[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${ruleChip(rules[r.id])}<br>${e(r.rule)}</li>`).join('')}</ul></details>`;
const banner = (cap: Capability, state: string) => state === 'active' ? '' : `<p class="note" data-institutional-module="${e(cap)}:${e(state)}">${e(label(capabilityLabels, cap))} is <strong>${e(state === 'not_requested' ? 'not active' : state.replace('_', ' '))}</strong> for this temple: setup can be prepared, but nothing is recorded or published until the Ministry activates it.</p>`;
const statusWord = (st: string) => { const w = st.replace(/[_-]/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };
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
const shell = (id: string, title: string, subtitle: string, body: string, actions = '') => drawer({ id, title, subtitle, close: institutionsUrl, back: institutionsUrl, backLabel: 'Temple institutions', actions, body });
const sideDrawer = (id: string, title: string, subtitle: string, close: string, body: string) => drawer({ id, title, subtitle, close, body });
const cardAction = (kind: string, source: string, ok: boolean) => ok ? button(instUrl('new-card', undefined, { kind, source }), 'Prepare public card', `data-new-card="${e(kind)}"`, true) : '';
const cardsList = (cards: { id: string; number: string; revision: number; status: string; texts: { en?: { title: string } } }[]) => cards.length ? `<ul data-source-cards>${cards.map(c => `<li>${link(instUrl('card', c.id), c.number + ' r' + c.revision, `data-card="${e(c.number)}"`)} ${statusChip(c.status)} ${e(c.texts.en?.title ?? '')}</li>`).join('')}</ul>` : '<p>No public card yet.</p>';

// Guided layer helpers (src/institutional-guide.ts): pre-filled reasons and dates (still editable, same checks), the next person after a send.
const todayIst = () => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
const why = (value: string, label = 'Reason (you can change it)') => input('reason', label, `minlength="5" maxlength="250" required value="${e(value)}"`);
const whyBack = (label = 'Why it goes back') => input('reason', label, 'minlength="5" maxlength="250" required placeholder="Tell them what to fix"');
const dated = (attrs: string) => attrs + ` value="${todayIst()}"`;
const amount = (minor: number) => (minor / 100).toFixed(minor % 100 ? 2 : 0);
const nextHint = (text: string, roles: string[], people: People, heading = 'Goes to') => `<div class="inst-after" data-inst-after><p><b>After you send it:</b> ${e(text)}</p><div class="person-grid">${peopleCards(people, roles, heading)}</div></div>`;
// The Executive Officer's own request, approved at once (src/institutional-eo.ts): said on the record's page.
const autoMark = (auto: boolean) => auto ? `<p class="inst-note" data-auto-approved>${chip('Auto-approved: asked by the Executive Officer', 'warn')}</p>` : '';
const autoNote = (note?: string) => !!note && note.startsWith(eoOwnReason);
const autoHistory = (history: { detail?: Record<string, unknown> }[]) => history.some(x => x.detail?.auto === true);
const facts = (body: string) => more('More details: history, records and changes', body);
const approvers = ['executive-officer', 'appointed-administrator'];
const page = (cap: Capability, v: { moduleState: string; personId?: string }, people: People, next: Parameters<typeof serviceGuide>[2], note: string) =>
  serviceGuide(cap, v.moduleState, next, people) + banner(cap, v.moduleState) + more('More details: the rules of this service', `<p class="note">${note}</p>`);
// The first piece of work for this person on this service, else a sensible default for what they can start.
function firstWork(cap: Capability, lists: Parameters<typeof workFor>[0], fallback: Parameters<typeof serviceGuide>[2]): Parameters<typeof serviceGuide>[2] {
  const w = workFor(lists), mine = w.mine.find(i => i.cap === cap), wait = w.waiting.find(i => i.cap === cap);
  if (mine) return { mine: true, title: mine.title, detail: mine.detail ?? 'Open it to see what is needed. The form is already filled where it can be.', href: mine.href, label: mine.action };
  if (wait) return { mine: false, title: wait.title + ': ' + (wait.detail ?? 'waiting').toLowerCase(), detail: 'Nothing for you to do until they act. You can call them.', roles: wait.waitingOn };
  return fallback;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Hub
function hubPage(v: Ov, templeName: string, work: ReturnType<typeof workFor> = { mine: [], waiting: [] }, people: People = {}) {
  const needs = (cap: string) => work.mine.filter(i => i.cap === cap).length;
  const cards = v.capabilities.map(c => {
    const n = needs(c.id), sv = services[c.id as Capability];
    const summary = Object.entries(c.counts).map(([k, x]) => `${x} ${e(k)}`).join(' · ');
    return `<article class="card inst-service-card" data-capability="${e(c.id)}:${e(c.state)}"><h3>${link(instUrl(c.id), sv.name, `data-capability-link="${e(c.id)}"`)}</h3><p>${e(sv.does)}</p>`
      + `<p class="inst-state" data-state="${e(c.state)}">${e(stateWords(c.state))}${n ? ` · <strong data-needs-you="${n}">${n} need${n === 1 ? 's' : ''} you</strong>` : ''}</p>`
      + `${summary ? `<p><small>${summary}</small></p>` : ''}${c.pending ? `<p><small data-module-pending>The Ministry is deciding: ${e(stateWords(c.pending.from))} → ${e(stateWords(c.pending.to))}</small></p>` : ''}</article>`;
  }).join('');
  const publicLink = `<a class="button btn-secondary" href="${e(publicInstitutionsUrl(v.temple.registryCode))}" data-public-page>Public page</a>`;
  const rules = more('More details: how switching on works and the rules', '<p class="note">Opt-in capabilities for this temple. Each is switched on by two Ministry people; until then it records nothing and shows nothing publicly. Clinical records of affiliated hospitals stay in their own health systems. Everything on the public page is a public card that a second person approved.</p>'
    + rulesNote(v.sources, v.productionReady, ['IN-12', 'IN-13', 'IN-14']));
  const board = institutionsToday(work, { personId: v.personId, capabilities: v.capabilities, can: {}, moduleNote: '', services: `<div class="cards inst-services" data-capabilities>${cards}</div>`, rules, people, publicLink, notices: '', teaches: false });
  return drawer({ id: 'page-title', title: 'Temple institutions today', subtitle: templeName, close: '/temple', back: '/temple', backLabel: 'Overview', body: stripDrawerLinks(board) + needHelp(people) });
}
export const pagePanels = { hubPage };

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Kalyana mantapa
type MV = Awaited<ReturnType<H['mantapa']['overview']>>;
function mantapaPage(v: MV, name: string, people: People = {}) {
  const halls = v.halls.map(h => [link(instUrl('hall', h.id), h.name, `data-hall="${e(h.code)}"`), String(h.capacity), rs(h.tariffMinor) + (h.pendingTariff ? ` <small>(new price ${rs(h.pendingTariff.amountMinor)} waiting)</small>` : ''),
    `<span data-hall-status="${e(h.code)}:${h.status}">${statusChip(h.status)}</span>`]);
  const prg = v.programmes.map(p => [`${link(instUrl('programme', p.id), p.title, `data-programme="${e(p.number)}"`)}<br><small>${e(label(v.kinds, p.kind))} · ${e(v.halls.find(h => h.code === p.hallCode)?.name ?? p.hallCode)}</small>`, `${e(p.day)} ${e(p.start)}–${e(p.end)}`,
    `<span data-programme-status="${e(p.number)}:${p.status}">${statusChip(p.status)}</span>`, `${rs(p.receivedMinor)} of ${rs(p.tariffMinor)}`]);
  const buttons = (v.can.propose ? button(instUrl('new-hall'), 'Add a hall', 'data-new-hall') : '') + ' ' + (v.can.book && v.halls.some(h => h.status === 'active') ? button(instUrl('new-programme'), 'Book a programme', 'data-new-programme') : '');
  return drawer({ id: 'page-title', title: 'Hall bookings', subtitle: `Kalyana mantapa · ${name} · ${v.from} to ${v.to}`, close: institutionsUrl, back: institutionsUrl, backLabel: 'Temple institutions', actions: buttons,
    body: page('mantapa', v, people, firstWork('mantapa', { me: v.personId, mantapa: v } as Parameters<typeof workFor>[0],
        v.can.book && v.halls.some(h => h.status === 'active') ? { mine: true, title: 'Book a programme', detail: 'Pick the hall, the day and the time. The accountant then takes the advance.', href: instUrl('new-programme'), label: 'Book a programme' }
        : v.halls.length ? null : { mine: false, title: 'Add the first hall', detail: 'The supervisor adds the hall and its price, then it is approved. Bookings open after that.', roles: ['module-supervisor'] }),
      'Halls are approved by an independent administrator. A booking is for one hall, one day and one time window, never overlaps another, and is refused on temple blackout days and festival days. A marriage is never listed publicly.')
      + section('Halls', table({ caption: 'Halls', head: ['Hall', 'Guests', 'Price', 'Status'], numeric: [1, 2], attrs: 'data-halls', rows: halls, empty: 'No halls yet.' }))
      + section('Programmes', table({ caption: 'Programmes', head: ['Programme', 'When', 'Status', 'Paid'], numeric: [3], attrs: 'data-programmes', rows: prg, empty: 'No programmes in this window.' })) });
}
function newHallDrawer(v: MV, people: People = {}) {
  return sideDrawer('new-hall-title', 'Add a hall', 'Its name, size and price per booking', instUrl('mantapa'), !v.can.propose ? turnBlock({ mine: false, title: 'The supervisor adds halls', detail: 'You can approve a hall once it is added.', roles: ['module-supervisor'] }, people)
    : form('/v1/institutional/halls', 'hall-propose', hidden('requestKey', key('hall')) + input('code', 'Hall code', 'required maxlength="16" pattern="[A-Za-z0-9\\-]{2,16}"') + input('name', 'Name', 'required minlength="3" maxlength="80"')
      + input('capacity', 'How many people it seats', 'required inputmode="numeric" pattern="\\d{2,5}" placeholder="for example 300"') + input('tariff', 'Price per booking in rupees', 'required inputmode="decimal" pattern="\\d{1,9}(\\.\\d{1,2})?" placeholder="for example 15000"'), 'Send for approval')
    + nextHint('the Executive Officer or the temple administrator approves the hall and its price. Bookings open after that.', approvers, people));
}
type HV = Awaited<ReturnType<H['mantapa']['hall']>>;
function hallDrawer(v: HV, people: People = {}) {
  const h = v.hall, open = h.status === 'proposed' || !!h.pendingTariff, what = h.pendingTariff ? 'the new price' : 'this hall';
  const turn = open ? (v.can.decide ? turnBlock({ mine: true, title: h.pendingTariff ? `Approve the new price of ${rs(h.pendingTariff.amountMinor)}` : `Approve ${h.name} at ${rs(h.tariffMinor)} a booking`, detail: `Asked by ${nameOf(people, h.pendingTariff?.proposedBy ?? h.proposedBy)}. Once approved, ${h.pendingTariff ? 'new bookings use this price' : 'the supervisor can book programmes in it'}.` }, people)
      : turnBlock({ mine: false, title: `${h.pendingTariff ? 'The new price' : 'This hall'} is waiting for approval`, detail: v.can.decideHeld ? 'You asked for it, or the amount is above what you can approve, so a different person approves it.' : 'An approver who did not ask for it decides.', roles: approvers }, people))
    : h.status === 'active' ? turnBlock({ mine: false, done: true, title: 'Open for bookings', detail: `${h.capacity} guests · ${rs(h.tariffMinor)} a booking.` }, people) : '';
  const decide = open ? (v.can.decide ? form('/v1/institutional/halls/decide', 'hall-approve', hidden('hall', h.id) + hidden('decision', 'approve') + why(`Checked and approved ${what}`), 'Approve')
      + otherAction('Send it back instead', form('/v1/institutional/halls/decide', 'hall-reject', hidden('hall', h.id) + hidden('decision', 'reject') + whyBack(), 'Send back', true))
    : `<p data-hall-awaiting class="inst-note">${v.can.decideHeld ? ((h.pendingTariff?.proposedBy ?? h.proposedBy) === v.personId ? 'You proposed this; a different approver decides.' : `${aboveLimitWords} <span data-above-limit></span>`) : 'Awaiting a different administrator with authority.'}</p>`) : '';
  const tariff = v.can.tariff ? otherAction('Change the price', form('/v1/institutional/halls/tariff', 'hall-tariff', hidden('hall', h.id) + input('tariff', 'New price for one booking (₹)', 'required inputmode="decimal" pattern="\\d{1,9}(\\.\\d{1,2})?"') + input('reason', 'Why the price changes', 'minlength="5" maxlength="250" required'), 'Send the new price for approval', true)
    + nextHint('the Executive Officer approves the new price. The old price stays until then.', approvers, people)) : '';
  return sideDrawer('hall-title', h.name, `${h.status === 'active' ? 'Open' : h.status === 'proposed' ? 'Waiting for approval' : statusWord(h.status)} · ${h.capacity} guests`, instUrl('mantapa'), turn + autoMark(autoHistory(h.history)) + decide + tariff
    + facts(`<dl><dt>Status</dt><dd>${statusChip(h.status)}</dd><dt>Capacity</dt><dd>${h.capacity}</dd><dt>Price per booking</dt><dd>${rs(h.tariffMinor)}</dd>${h.pendingTariff ? `<dt>New price asked</dt><dd data-pending-tariff>${rs(h.pendingTariff.amountMinor)} asked by ${e(nameOf(people, h.pendingTariff.proposedBy))}</dd>` : ''}<dt>Reference</dt><dd>${e(h.number)} · ${e(h.code)}</dd></dl>`
      + section('Price history', table({ caption: 'Tariff history', head: ['From', 'Price', 'Approved by'], attrs: 'data-tariff-history', rows: h.tariffHistory.map(t => [e(ist(t.from)), rs(t.amountMinor), e(nameOf(people, t.by))]), empty: 'Not approved yet.' }))
      + section('Recent programmes', table({ caption: 'Programmes', head: ['Programme', 'Day', 'Status'], rows: v.programmes.slice(0, 10).map(p => [e(p.number), e(p.day), statusChip(p.status)]), empty: 'None.' })) + trail(v.events, 'data-hall-events')));
}
function newProgrammeDrawer(v: MV, hall?: string, people: People = {}) {
  const halls = v.halls.filter(h => h.status === 'active');
  return sideDrawer('new-programme-title', 'Book a programme', 'One hall, one day, one time window', instUrl('mantapa'), !v.can.book ? turnBlock({ mine: false, title: 'The supervisor books programmes', detail: 'Call them with the family’s name, the day and the time.', roles: ['module-supervisor'] }, people) : !halls.length ? turnBlock({ mine: false, title: 'No hall is approved yet', detail: 'A hall must be added and approved before it can be booked.', roles: approvers }, people)
    : form('/v1/institutional/programmes', 'programme-book', hidden('requestKey', key('prg')) + select('hall', 'Hall', halls.map(h => [h.id, `${h.name} (${rs(h.tariffMinor)})`]), hall) + select('kind', 'Kind', v.kinds)
      + input('title', 'Title', 'required minlength="3" maxlength="120"') + input('day', 'Day', 'type="date" required') + input('start', 'Starts at (24-hour, like 09:00)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d" placeholder="09:00" value="09:00"') + input('end', 'Ends at (24-hour, like 13:00)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d" placeholder="13:00" value="13:00"')
      + input('guests', 'Expected guests', 'required inputmode="numeric" pattern="\\d{1,5}"') + input('organiserName', 'Organiser or family contact', 'required minlength="3" maxlength="100"')
      + input('organiserPhone', 'Their mobile number (10 digits)', 'required inputmode="numeric" pattern="[6-9]\\d{9}" placeholder="98xxxxxxxx"') + consentBox('organiser'), 'Book')
    + nextHint('the accountant takes the advance. The booking is confirmed when the advance is paid.', ['accountant'], people, 'Next'));
}
type PV = Awaited<ReturnType<H['mantapa']['programme']>>;
function programmeDrawer(v: PV, people: People = {}) {
  const p = v.programme, c = v.can, advanceLeft = Math.max(p.advanceDueMinor - p.receivedMinor, 0), payKind = advanceLeft > 0 ? 'advance' : 'balance', payAmount = advanceLeft > 0 ? advanceLeft : v.balanceMinor;
  const refundLeft = p.refundDueMinor - p.refundedMinor;
  const turn = p.status === 'cancelled' ? (refundLeft > 0 ? (c.refund ? turnBlock({ mine: true, title: `Pay back ${rs(refundLeft)} to ${p.organiser.name}`, detail: 'The programme was cancelled. Record the refund once the money is handed over.' }, people) : turnBlock({ mine: false, title: `${rs(refundLeft)} is owed back to the family`, detail: 'The accountant pays it and records it.', roles: ['accountant'] }, people))
      : turnBlock({ mine: false, done: true, title: 'Cancelled', detail: 'Nothing more to do.' }, people))
    : p.status === 'requested' ? (c.pay ? turnBlock({ mine: true, title: `Take the advance of ${rs(advanceLeft || p.advanceDueMinor)}`, detail: `The booking is confirmed once the advance is paid. Call ${p.organiser.name} if they have not come yet.` }, people) : turnBlock({ mine: false, title: 'Waiting for the advance', detail: 'The accountant takes the advance from the family. The booking is confirmed when it is paid.', roles: ['accountant'] }, people))
    : p.status === 'confirmed' ? (c.pay && v.balanceMinor > 0 ? turnBlock({ mine: true, title: `Take the balance of ${rs(v.balanceMinor)}`, detail: `Confirmed for ${p.day}, ${p.start} to ${p.end}.` }, people) : c.complete && p.day <= todayIst() ? turnBlock({ mine: true, title: 'Mark the programme as held', detail: `It was on ${p.day}.` }, people)
      : turnBlock({ mine: false, done: true, title: `Confirmed for ${p.day}, ${p.start} to ${p.end}`, detail: v.balanceMinor > 0 ? `Balance of ${rs(v.balanceMinor)} is still to be paid to the accountant.` : 'Fully paid. Mark it as held after the day.' }, people))
    : turnBlock({ mine: false, done: true, title: 'Held', detail: 'This programme is over.' }, people);
  const pay = c.pay && payAmount > 0 ? form('/v1/institutional/programmes/payments', 'programme-payment', hidden('programme', p.id) + select('kind', 'Payment', [['advance', 'Advance'], ['balance', 'Balance']], payKind) + input('amount', 'Amount (₹)', `required inputmode="decimal" value="${amount(payAmount)}"`)
    + select('mode', 'How they paid', paymentModes.map(m => [m, m])) + input('reference', 'Reference (not for cash)', 'maxlength="64"'), 'Record payment') : '';
  const payOther = c.pay && payAmount <= 0 ? otherAction('Record another payment', form('/v1/institutional/programmes/payments', 'programme-payment', hidden('programme', p.id) + select('kind', 'Payment', [['advance', 'Advance'], ['balance', 'Balance']], 'balance') + input('amount', 'Amount (₹)', 'required inputmode="decimal"')
    + select('mode', 'How they paid', paymentModes.map(m => [m, m])) + input('reference', 'Reference (not for cash)', 'maxlength="64"'), 'Record payment')) : '';
  const refund = c.refund ? form('/v1/institutional/programmes/refunds', 'programme-refund', hidden('programme', p.id) + input('amount', 'Refund (₹)', `required inputmode="decimal" value="${amount(refundLeft)}"`) + select('mode', 'How it was paid back', paymentModes.map(m => [m, m])) + input('reference', 'Reference (not for cash)', 'maxlength="64"'), 'Record refund') : '';
  const complete = c.complete ? (p.day <= todayIst() ? '' : '<p class="inst-note">You can mark it as held after the day.</p>') + form('/v1/institutional/programmes/complete', 'programme-complete', hidden('programme', p.id) + input('note', 'Note (optional)', 'maxlength="250"'), 'Mark as held', p.day > todayIst()) : '';
  const resched = c.reschedule ? otherAction('Change the day or time', form('/v1/institutional/programmes/reschedule', 'programme-reschedule', hidden('programme', p.id) + input('day', 'New day', `type="date" required value="${e(p.day)}"`) + input('start', 'Starts at', `required pattern="([01]\\d|2[0-3]):[0-5]\\d" value="${e(p.start)}"`) + input('end', 'Ends at', `required pattern="([01]\\d|2[0-3]):[0-5]\\d" value="${e(p.end)}"`) + input('reason', 'Why it moves', 'minlength="5" maxlength="250" required'), 'Move the programme', true)) : '';
  const cancel = c.cancel ? otherAction('Cancel the booking', form('/v1/institutional/programmes/cancel', 'programme-cancel', hidden('programme', p.id) + `<p data-refund-if-cancelled>If cancelled today the family gets back ${rs(v.refundIfCancelledMinor)}.</p>` + input('reason', 'Why it is cancelled', 'minlength="5" maxlength="250" required'), 'Cancel programme', true)) : '';
  const cards = p.kind === 'marriage' ? '<p data-marriage-private>A marriage is never listed publicly.</p>' : cardsList(v.cards) + cardAction('programme', p.id, c.list);
  const organiser = `<div class="inst-who-one"><span class="path-eyebrow">Family contact</span><p data-organiser>${callLink(p.organiser.name, p.organiser.phone)}</p></div>`;
  return sideDrawer('programme-title', p.title, `${e(p.hallName)} · ${e(p.day)}, ${e(p.start)} to ${e(p.end)}`, instUrl('mantapa'), turn + pay + refund + complete + organiser + payOther + resched + cancel
    + `<div class="inst-money"><div><small>Price</small><b>${rs(p.tariffMinor)}</b></div><div><small>Advance</small><b>${rs(p.advanceDueMinor)}</b></div><div><small>Paid so far</small><b data-received>${rs(p.receivedMinor)}</b></div><div><small>Still to pay</small><b>${rs(v.balanceMinor)}</b></div>${p.refundDueMinor ? `<div><small>Owed back</small><b data-refund-due>${rs(p.refundDueMinor)} (paid back ${rs(p.refundedMinor)})</b></div>` : ''}</div>`
    + section('Public notice', cards)
    + facts(`<dl><dt>Status</dt><dd data-programme-state="${p.status}">${statusChip(p.status)}</dd><dt>Kind</dt><dd>${e(label(pairs([['marriage', 'Marriage'], ['cultural', 'Cultural programme'], ['discourse', 'Discourse'], ['community', 'Community function']]), p.kind))}</dd><dt>Guests</dt><dd>${p.expectedGuests}</dd><dt>Reference</dt><dd>${e(p.number)}</dd></dl>`
      + section('Payments', table({ caption: 'Payments', head: ['Receipt', 'Kind', 'Amount', 'Mode'], numeric: [2], attrs: 'data-payments', rows: p.payments.map(x => [e(x.number), e(x.kind), rs(x.amountMinor), e(x.mode)]), empty: 'None.' })) + historyList(p.history) + trail(v.events, 'data-programme-events')));
}
// ---------------------------------------------------------------------------------------------------------------------------------------------
// Publications and media
type PubV = Awaited<ReturnType<H['content']['publications']>>;
function publicationsPage(v: PubV, name: string, people: People = {}) {
  const rows = v.publications.map(p => [`${link(instUrl('publication', p.id), p.title, `data-publication="${e(p.number)}"`)}<br><small>${e(label(v.kinds, p.kind))} · ${e(p.language)} · ${e(p.author)}</small>`,
    p.rights ? `Until ${e(p.rights.expiresOn)}${p.rightsLapsed ? ' ' + chip('expired', 'danger') : ''}` : (p.media ? 'Not recorded yet' : '—'),
    `<span data-publication-status="${e(p.number)}:${p.status}">${statusChip(p.status)}</span>${p.card === 'published' ? ' <small>on the public page</small>' : ''}`]);
  return drawer({ id: 'page-title', title: 'Temple books and media', subtitle: `Publications and permitted media · ${name}`, close: institutionsUrl, back: institutionsUrl, backLabel: 'Temple institutions', actions: v.can.create ? button(instUrl('new-publication'), 'Add a book or recording', 'data-new-publication') : '',
    body: page('publications', v, people, firstWork('publications', { me: v.personId, publications: v } as Parameters<typeof workFor>[0],
        v.can.create ? { mine: true, title: 'Add a book or recording', detail: 'Give its title and a short summary. Add the file and the permission to publish when you have them.', href: instUrl('new-publication'), label: 'Add a book or recording' } : null),
      'Media is published only with a recorded permission that a different person clears. A file is described by name, type, size and checksum; when uploaded (IN-16) it is kept only in private storage, and the public can download it only from a published card.')
      + section('Books and recordings', table({ caption: 'Publications and media', head: ['Title', 'Permission to publish', 'Status'], attrs: 'data-publications', rows, empty: 'Nothing catalogued yet.' })) });
}
function newPublicationDrawer(v: PubV, people: People = {}) {
  return sideDrawer('new-publication-title', 'Add a book or recording', 'Books, periodicals, audio, video, photographs', instUrl('publications'), !v.can.create ? turnBlock({ mine: false, title: 'The supervisor adds books and recordings', roles: ['module-supervisor'] }, people)
    : form('/v1/institutional/publications', 'publication-create', hidden('requestKey', key('pub')) + select('kind', 'Kind', v.kinds) + select('language', 'Language', v.languages) + input('title', 'Title', 'required minlength="3" maxlength="160"') + input('author', 'Author or source', 'required minlength="2" maxlength="120"')
      + textarea('summary', 'Summary', 'required minlength="10" maxlength="600"') + input('isbn', 'ISBN (optional)', 'maxlength="17"') + '<fieldset><legend>Media file (optional; described, not stored)</legend>' + input('mediaName', 'File name', 'maxlength="120"')
      + select('mediaMime', 'Type', [['', 'No file'], ...v.settings.mediaMimeTypes.map(m => [m, m] as [string, string])]).replace(' required', '') + input('mediaSizeBytes', 'Size (bytes)', 'inputmode="numeric"') + input('mediaSha256', 'SHA-256 (64 hex)', 'pattern="[0-9a-f]{64}" maxlength="64"') + '</fieldset>', 'Add to the list')
    + nextHint('add the permission to publish (for a file), then the Executive Officer clears it.', approvers, people));
}
type PubD = Awaited<ReturnType<H['content']['publication']>>;
function publicationDrawer(v: PubD, people: People = {}) {
  const p = v.publication, c = v.can;
  const turn = p.status === 'draft' ? (c.rights && p.media && !p.rights ? turnBlock({ mine: true, title: 'Record the permission to publish', detail: 'Who holds the rights, and until when. Then a different person clears it.' }, people)
      : c.clear ? turnBlock({ mine: true, title: 'Check it and clear it for publishing', detail: 'Read the summary and the permission below.' }, people)
      : turnBlock({ mine: false, title: 'Waiting to be cleared', detail: c.clearHeld ? 'You catalogued this or recorded its permission, so a different person clears it.' : 'An approver checks it and clears it.', roles: approvers }, people))
    : turnBlock({ mine: false, done: true, title: statusWord(p.status), detail: p.status === 'withdrawn' ? 'It no longer shows anywhere.' : 'Cleared. Prepare a public notice to list it on the public page.' }, people);
  const rights = c.rights && p.media ? (p.rights ? otherAction : (_l: string, b: string) => b)('Change the permission', form('/v1/institutional/publications/rights', 'publication-rights', hidden('publication', p.id) + input('holder', 'Who holds the rights', 'required minlength="3" maxlength="120"') + select('basis', 'On what basis', pairs(rightsBasisLabels))
    + input('grantedOn', 'Permission given on', dated('type="date" required')) + input('expiresOn', 'Valid until', 'type="date" required') + input('evidenceRef', 'Letter or file number (kept by the temple)', 'required maxlength="64"'), 'Record permission')) : '';
  const clear = p.status === 'draft' ? (c.clear ? form('/v1/institutional/publications/clear', 'publication-clear', hidden('publication', p.id) + hidden('decision', 'clear') + why('Checked the content and the permission'), 'Clear for publication')
    + otherAction('Send it back instead', form('/v1/institutional/publications/clear', 'publication-reject', hidden('publication', p.id) + hidden('decision', 'reject') + whyBack(), 'Send back', true))
    : `<p data-clear-awaiting class="inst-note">${c.clearHeld ? 'You catalogued this or recorded its permission; a different approver clears it.' : 'Awaiting a different administrator.'}</p>`) : '';
  const withdraw = c.withdraw ? otherAction('Withdraw it', form('/v1/institutional/publications/withdraw', 'publication-withdraw', hidden('publication', p.id) + input('reason', 'Why it is withdrawn', 'minlength="5" maxlength="250" required'), 'Withdraw', true)) : '';
  return sideDrawer('publication-title', p.title, `${p.kind} · ${p.language} · ${p.author}`, instUrl('publications'), turn + autoMark(autoHistory(p.history)) + rights + clear
    + `<p>${e(p.summary)}</p>` + (p.rights ? `<p data-rights><small>Permission: ${e(p.rights.holder)} · ${e(label(rightsBasisLabels, p.rights.basis))} · until ${e(p.rights.expiresOn)}</small></p>` : '')
    + mediaSection(p, { upload: c.rights }, v.settings) + section('Public notice', cardsList(v.cards) + cardAction('publication', p.id, c.draftCard)) + withdraw
    + facts(`<dl><dt>Status</dt><dd>${statusChip(p.status)}</dd><dt>Reference</dt><dd>${e(p.number)}</dd>${p.media ? `<dt>File</dt><dd>${e(p.media.name)} · ${e(p.media.mime)} · ${p.media.sizeBytes} bytes<br><small>${e(p.media.sha256)}</small></dd>` : ''}</dl>` + trail(v.events, 'data-publication-events')));
}
// ---------------------------------------------------------------------------------------------------------------------------------------------
// Religious education
type EV = Awaited<ReturnType<H['education']['overview']>>;
function educationPage(v: EV, name: string, people: People = {}) {
  const rows = v.courses.map(c => [`${link(instUrl('course', c.id), c.title, `data-course="${e(c.code)}"`)}<br><small>${e(label(pairs(levelLabels), c.level))} · ${e(c.language)}</small>`, `${e(c.teacherName)}`,
    c.schedule.map(s => `${weekdayNames[s.weekday].slice(0, 3)} ${e(s.start)}`).join(', '), `${c.enrolled} of ${c.capacity}`, `<span data-course-status="${e(c.code)}:${c.status}">${statusChip(c.status)}</span>`]);
  return drawer({ id: 'page-title', title: 'Classes', subtitle: `Religious education · ${name}`, close: institutionsUrl, back: institutionsUrl, backLabel: 'Temple institutions', actions: v.can.create ? button(instUrl('new-course'), 'New class', 'data-new-course') : '',
    body: page('education', v, people, firstWork('education', { me: v.personId, education: v } as Parameters<typeof workFor>[0],
        v.can.create ? { mine: true, title: 'Create a class', detail: 'Give the class a name, the teacher, the day of the week and the time. Then open it for enrolment.', href: instUrl('new-course'), label: 'New class' }
        : v.can.enrol && v.courses.some(c => c.status === 'open') ? { mine: true, title: 'Enrol a student', detail: 'Open the class below and fill in the student. A child needs a guardian’s name and mobile.', href: instUrl('course', v.courses.find(c => c.status === 'open')!.id), label: 'Open the class' } : null),
      'Teachers record attendance for each class day; a certificate is computed from that record and approved by someone who recorded none of it. Children need a guardian; student details are erased after the retention period.')
      + section('Classes', table({ caption: 'Courses', head: ['Class', 'Teacher', 'When', 'Places taken', 'Status'], attrs: 'data-courses', rows, empty: 'No classes yet.' })) });
}
function newCourseDrawer(v: EV, people: People = {}) {
  return sideDrawer('new-course-title', 'New class', 'Saved as a draft; open it to start enrolling', instUrl('education'), !v.can.create ? turnBlock({ mine: false, title: 'The supervisor creates classes', roles: ['module-supervisor'] }, people)
    : form('/v1/institutional/courses', 'course-create', hidden('requestKey', key('crs')) + input('code', 'Course code', 'required maxlength="24"') + input('title', 'Title', 'required minlength="3" maxlength="120"') + select('language', 'Language', pairs([['kn', 'Kannada'], ['en', 'English'], ['sa', 'Sanskrit']]))
      + select('level', 'Level', pairs(levelLabels)) + input('teacherName', 'Teacher', 'required minlength="3" maxlength="100"') + select('teacherPersonId', 'Teacher on the staff list (only they can mark attendance)', [['', 'Anyone who teaches here'], ...(people['ritual-lead'] ?? []).filter(p => p.login).map(p => [p.login!, p.name] as [string, string])]).replace(' required', '')
      + input('startDay', 'First day', dated('type="date" required')) + input('endDay', 'Last day', 'type="date" required') + select('weekday', 'Class day', weekdayNames.map((n, i) => [String(i), n])) + input('start', 'From (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"')
      + input('end', 'To (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('capacity', `Batch size (up to ${v.settings.maxBatchSize})`, 'required inputmode="numeric"') + input('minAge', `Minimum age (not below ${v.settings.educationMinAge})`, 'inputmode="numeric"'), 'Save the class'));
}
type CV = Awaited<ReturnType<H['education']['course']>>;
function courseDrawer(v: CV, people: People = {}) {
  const c = v.course, k = v.can, live = v.roster.filter(r => r.status === 'enrolled'), marked = v.sessions.some(s => s.day === todayIst());
  const toCertify = v.roster.filter(r => r.certificate?.status === 'proposed');
  const turn = c.status === 'draft' ? (k.status ? turnBlock({ mine: true, title: 'Open the class for enrolment', detail: 'Once open, the help desk can enrol students.' }, people) : turnBlock({ mine: false, title: 'Not open yet', detail: 'The supervisor opens it for enrolment.', roles: ['module-supervisor'] }, people))
    : c.status === 'open' ? (k.attend && live.length && !marked ? turnBlock({ mine: true, title: `Mark today’s attendance for ${live.length} student${live.length === 1 ? '' : 's'}`, detail: 'Everyone is marked present; change only those who are absent.' }, people)
      : k.certify && toCertify.length ? turnBlock({ mine: true, title: `Approve ${toCertify.length} certificate${toCertify.length === 1 ? '' : 's'}`, detail: 'See the roster below.' }, people)
      : k.enrol ? turnBlock({ mine: true, title: `Enrol students (${live.length} of ${c.capacity} places taken)`, detail: c.teacherName ? `The teacher is ${c.teacherName}.` : '' }, people)
      : turnBlock({ mine: false, done: true, title: `Open · ${live.length} of ${c.capacity} places taken`, detail: `Teacher ${c.teacherName || 'not named'}. Classes ${c.startDay} to ${c.endDay}.` }, people))
    : turnBlock({ mine: false, done: true, title: statusWord(c.status), detail: 'No more enrolments or attendance.' }, people);
  const close = k.status && c.status === 'open' ? otherAction('Close the class', form('/v1/institutional/courses/status', 'course-close', hidden('course', c.id) + hidden('status', 'closed') + input('reason', 'Why it closes', 'minlength="5" maxlength="250" required'), 'Close course', true)) : '';
  const openIt = k.status && c.status === 'draft' ? form('/v1/institutional/courses/status', 'course-open', hidden('course', c.id) + hidden('status', 'open'), 'Open for enrolment') : '';
  const attend = k.attend && live.length ? form('/v1/institutional/attendance', 'course-attendance', hidden('course', c.id) + input('day', 'Class day', dated('type="date" required')) + live.map(r => select('marks.' + r.id, r.student.name, [['present', 'Present'], ['absent', 'Absent']], 'present')).join('')
    + input('reason', 'Reason (only to correct a day already marked)', 'maxlength="250"'), 'Save attendance') : '';
  const enrolForm = k.enrol ? form('/v1/institutional/enrolments', 'course-enrol', hidden('requestKey', key('enr')) + hidden('course', c.id) + input('studentName', 'Student name', 'required minlength="3" maxlength="100"') + input('dob', 'Date of birth', 'type="date" required')
    + input('guardianName', `Parent or guardian (needed under ${v.settings.guardianBelowAge})`, 'maxlength="100"') + input('guardianPhone', 'Their mobile number', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + consentBox('guardian'), 'Enrol') : '';
  const attendFirst = k.attend && live.length && !marked;
  const roster = table({ caption: 'Students', head: ['Student', 'Status', 'Attendance', 'Certificate', ''], attrs: 'data-roster', rows: v.roster.map(r => [`<span data-student="${e(r.number)}">${e(r.student.name)}</span>${r.student.guardianName ? '<br><small>guardian ' + e(r.student.guardianName) + '</small>' : ''}`, statusChip(r.status),
    `${r.attendance.present} of ${r.attendance.total} (${r.attendance.percent}%)`, r.certificate ? `<span data-certificate="${e(r.number)}:${r.certificate.status}">${statusChip(r.certificate.status)} ${e(r.certificate.number)}</span>` : '—',
    [r.status === 'enrolled' && !r.certificate && k.propose ? form('/v1/institutional/certificates', 'certificate-propose', hidden('enrolment', r.id), 'Propose certificate', true) : '',
      r.certificate?.status === 'proposed' && k.certify ? form('/v1/institutional/certificates/decide', 'certificate-approve', hidden('enrolment', r.id) + hidden('decision', 'approve') + why('Attendance and work checked'), 'Approve certificate')
        + otherAction('Send it back', form('/v1/institutional/certificates/decide', 'certificate-reject', hidden('enrolment', r.id) + hidden('decision', 'reject') + whyBack(), 'Send back', true)) : ''].join('')]), empty: 'Nobody enrolled yet.' });
  return sideDrawer('course-title', c.title, `${c.teacherName ? 'Teacher ' + c.teacherName + ' · ' : ''}${c.startDay} to ${c.endDay}`, instUrl('education'), turn + autoMark(v.roster.some(r => autoNote(r.certificate?.note))) + openIt
    + (attendFirst ? attend + otherAction('Enrol a student', enrolForm) : enrolForm + (attend ? otherAction('Mark attendance for a day', attend) : ''))
    + section('Students', roster) + section('Public notice', cardsList(v.cards) + cardAction('course', c.id, k.draftCard)) + close
    + facts(`<dl><dt>Status</dt><dd>${statusChip(c.status)}</dd><dt>Places</dt><dd>${live.length} of ${c.capacity}</dd><dt>Reference</dt><dd>${e(c.number)} · ${e(c.code)}</dd></dl>`
      + section('Class days', table({ caption: 'Sessions', head: ['Day', 'Present', 'Marked', 'Recorded by'], attrs: 'data-sessions', rows: v.sessions.map(s => [e(s.day), String(s.present), String(s.marked), e(nameOf(people, s.recordedBy))]), empty: 'None recorded.' })) + trail(v.events, 'data-course-events')));
}
// ---------------------------------------------------------------------------------------------------------------------------------------------
// Goshala
type GV = Awaited<ReturnType<H['goshala']['overview']>>;
function goshalaPage(v: GV, name: string, people: People = {}) {
  const animals = v.animals.map(a => [`${link(instUrl('animal', a.id), a.tag, `data-animal="${e(a.tag)}"`)}${a.name ? '<br><small>' + e(a.name) + '</small>' : ''}`, e(label(pairs(v.species), a.species)) + ' · ' + a.sex, e(a.shed),
    `<span data-animal-status="${e(a.tag)}:${a.status}">${statusChip(a.status)}</span>${a.pendingEvent ? ' ' + chip('change waiting to be confirmed', 'warn') : ''}`]);
  const actions = (v.can.register ? button(instUrl('new-animal'), 'Register an animal', 'data-new-animal') + ' ' : '') + (v.can.operate ? button(instUrl('feed'), 'Feed and produce', 'data-goshala-feed', true) + ' ' : '') + (v.can.sponsor ? button(instUrl('sponsor'), 'Record sponsorship', 'data-goshala-sponsor', true) : '');
  return drawer({ id: 'page-title', title: 'Goshala', subtitle: name, close: institutionsUrl, back: institutionsUrl, backLabel: 'Temple institutions', actions,
    body: page('goshala', v, people, firstWork('goshala', { me: v.personId, goshala: v } as Parameters<typeof workFor>[0],
        v.can.operate && v.animals.length ? { mine: true, title: 'Log today’s feed', detail: 'One line per shed: what was given and how many kilograms. Milk and other produce go in the same place.', href: instUrl('feed'), label: 'Feed and produce' }
        : v.can.register ? { mine: true, title: 'Register an animal', detail: 'Tag number, species, shed and the day it arrived.', href: instUrl('new-animal'), label: 'Register an animal' }
        : v.can.sponsor ? { mine: true, title: 'Record a sponsorship', detail: 'Name and mobile of the sponsor, the amount and how it was paid. A receipt is made.', href: instUrl('sponsor'), label: 'Record sponsorship' } : null),
      'Animals are registered by tag. A death or transfer is confirmed by a different person. Veterinary and clinical details are not kept here: only an external reference to the veterinary record.')
      + (v.feedGaps.length ? `<p class="note" data-feed-gaps="${v.feedGaps.length}">Feed not logged yet for: ${v.feedGaps.slice(0, 8).map(g => e(g.shed + ' ' + g.day)).join(', ')}</p>` : '')
      + section('Animals', table({ caption: 'Animals', head: ['Tag', 'Species', 'Shed', 'Status'], attrs: 'data-animals', rows: animals, empty: 'No animals registered yet.' }))
      + more('Feed, produce and sponsorship records', section('Feed (last 7 days)', table({ caption: 'Feed', head: ['Day', 'Shed', 'Item', 'Kg'], numeric: [3], attrs: 'data-feed', rows: v.feed.slice(0, 40).map(f => [e(f.day), e(f.shed), e(label(feedItems, f.item)), String(f.quantityKg)]), empty: 'No feed logged.' }))
      + section('Produce (last 7 days)', table({ caption: 'Produce', head: ['Day', 'Shed', 'Kind', 'Quantity'], numeric: [3], attrs: 'data-produce', rows: v.produce.slice(0, 40).map(f => [e(f.day), e(f.shed), e(f.kind), `${f.quantity} ${e(f.unit)}`]), empty: 'No produce logged.' }))
      + section('Sponsorships', table({ caption: 'Sponsorships', head: ['Receipt', 'Sponsor', 'For', 'Amount', 'Until'], numeric: [3], attrs: 'data-sponsorships', rows: v.sponsorships.map(s => [e(s.number), e(s.sponsor.name), s.animalTag ? e(s.animalTag) : 'The goshala', rs(s.amountMinor), e(s.to)]), empty: 'None recorded.' }))) });
}
function newAnimalDrawer(v: GV, people: People = {}) {
  return sideDrawer('new-animal-title', 'Register an animal', 'Tag, species and shed', instUrl('goshala'), !v.can.register ? turnBlock({ mine: false, title: 'The supervisor registers animals', roles: ['module-supervisor'] }, people)
    : form('/v1/institutional/animals', 'animal-register', hidden('requestKey', key('ani')) + input('tag', 'Tag', 'required maxlength="20"') + select('species', 'Species', v.species) + select('sex', 'Sex', [['female', 'Female'], ['male', 'Male']]) + select('source', 'Source', pairs(sourceLabels))
      + input('arrivedOn', 'Arrived or born on', dated('type="date" required')) + input('shed', 'Shed', 'required maxlength="12"') + input('name', 'Name (optional)', 'maxlength="40"') + input('vetRef', 'Veterinary record reference (optional, external)', 'maxlength="40"'), 'Register'));
}
function feedDrawer(v: GV, people: People = {}) {
  const shed = v.animals.find(a => a.status === 'active')?.shed ?? '';
  return sideDrawer('goshala-feed-title', 'Feed and produce', 'Daily logs by shed', instUrl('goshala'), !v.can.operate ? turnBlock({ mine: false, title: 'The supervisor logs feed and produce', roles: ['module-supervisor'] }, people)
    : form('/v1/institutional/feed', 'feed-log', input('shed', 'Shed', `required maxlength="12" value="${e(shed)}"`) + input('day', 'Day', dated('type="date" required')) + select('item', 'Feed', pairs(feedItems)) + input('quantityKg', 'Quantity (kg)', 'required inputmode="decimal"'), 'Log feed')
      + otherAction('Log milk or other produce', form('/v1/institutional/produce', 'produce-log', input('shed', 'Shed', `required maxlength="12" value="${e(shed)}"`) + input('day', 'Day', dated('type="date" required')) + select('kind', 'Produce', pairs(produceKinds)) + input('quantity', 'Quantity', 'required inputmode="decimal"'), 'Log produce', true)));
}
function sponsorDrawer(v: GV, people: People = {}) {
  const animals = v.animals.filter(a => a.status === 'active');
  return sideDrawer('goshala-sponsor-title', 'Record a sponsorship', 'Receipt and journal entry; masked afterwards', instUrl('goshala'), !v.can.sponsor ? turnBlock({ mine: false, title: 'The accountant records sponsorships', detail: 'Send the sponsor to them, or call them.', roles: ['accountant'] }, people)
    : form('/v1/institutional/sponsorships', 'sponsorship-record', hidden('requestKey', key('spn')) + input('sponsorName', 'Sponsor', 'required minlength="3" maxlength="100"') + input('sponsorPhone', 'Mobile', 'required inputmode="numeric" pattern="[6-9]\\d{9}"')
      + select('animal', 'For', [['', 'The goshala'], ...animals.map(a => [a.id, a.tag] as [string, string])]).replace(' required', '') + input('amount', `Amount (₹, at least ${rs(v.settings.sponsorMinMinor)})`, 'required inputmode="decimal"') + select('mode', 'Mode', v.sponsorModes)
      + input('reference', 'UPI or bank reference (leave empty for cash)', 'maxlength="64"') + input('months', `Months (usually ${v.settings.sponsorPeriodMonths})`, `inputmode="numeric" value="${v.settings.sponsorPeriodMonths}"`), 'Record sponsorship'));
}
type AV = Awaited<ReturnType<H['goshala']['animal']>>;
function animalDrawer(v: AV, people: People = {}) {
  const a = v.animal, c = v.can, pend = a.events.find(x => x.status === 'recorded');
  const evWord = (t: string) => t === 'move' ? 'move to another shed' : t === 'transfer-out' ? 'transfer out' : t;
  const turn = pend ? (c.confirm ? turnBlock({ mine: true, title: `Confirm the ${evWord(pend.type)}`, detail: `Recorded by ${nameOf(people, pend.by)} for ${pend.day}.` }, people)
      : turnBlock({ mine: false, title: `The ${evWord(pend.type)} is waiting to be confirmed`, detail: 'A different person confirms it.', roles: approvers }, people))
    : turnBlock({ mine: false, done: true, title: `${statusWord(a.status)} · shed ${a.shed}`, detail: `${label(sourceLabels, a.source)} on ${a.arrivedOn}.` }, people);
  const ev = c.event ? otherAction('Record a move, transfer or death', form('/v1/institutional/animals/events', 'animal-event', hidden('animal', a.id) + select('type', 'What happened', [['move', 'Move to another shed'], ['transfer-out', 'Transfer out'], ['death', 'Death']]) + input('day', 'Day', dated('type="date" required'))
    + input('shed', 'New shed (for a move)', 'maxlength="12"') + input('to', 'Where it went (for a transfer)', 'maxlength="120"') + input('reason', 'Note', 'maxlength="250"'), 'Record', true) + nextHint('a different person confirms it.', approvers, people)) : '';
  const confirm = pend ? (c.confirm ? form('/v1/institutional/animals/confirm', 'animal-confirm', hidden('animal', a.id) + hidden('decision', 'confirm') + why(`Checked the ${evWord(pend.type)}`), 'Confirm ' + pend.type)
    + otherAction('Send it back instead', form('/v1/institutional/animals/confirm', 'animal-reject', hidden('animal', a.id) + hidden('decision', 'reject') + whyBack(), 'Send back', true))
    : `<p data-confirm-awaiting class="inst-note">${e(pend.type)} recorded by ${e(nameOf(people, pend.by))}; a different person confirms it.</p>`) : '';
  return sideDrawer('animal-title', `Tag ${a.tag}`, `${a.species} · shed ${a.shed}`, instUrl('goshala'), turn + autoMark(a.events.some(ev => autoNote(ev.note))) + confirm + ev
    + facts(`<dl><dt>Status</dt><dd>${statusChip(a.status)}</dd><dt>Shed</dt><dd>${e(a.shed)}</dd><dt>Came from</dt><dd>${e(label(sourceLabels, a.source))} on ${e(a.arrivedOn)}</dd>${a.vetRef ? `<dt>Veterinary record</dt><dd>${e(a.vetRef)} (external)</dd>` : ''}<dt>Reference</dt><dd>${e(a.number)}</dd></dl>`
      + section('Events', table({ caption: 'Events', head: ['Day', 'Event', 'Status', 'By'], attrs: 'data-animal-events', rows: a.events.map(x => [e(x.day), e(x.type) + (x.to ? ' → ' + e(x.to) : x.shed ? ' → ' + e(x.shed) : ''), statusChip(x.status), e(nameOf(people, x.by))]), empty: 'None.' }))
      + section('Sponsorships', table({ caption: 'Sponsorships', head: ['Receipt', 'Sponsor', 'Amount'], numeric: [2], rows: v.sponsorships.map(s => [e(s.number), e(s.sponsor.name), rs(s.amountMinor)]), empty: 'None.' })) + trail(v.events, 'data-animal-trail')));
}
// ---------------------------------------------------------------------------------------------------------------------------------------------
// Scholarships
type SV = Awaited<ReturnType<H['scholarships']['overview']>>;
function scholarshipsPage(v: SV, name: string, people: People = {}) {
  const schemes = v.schemes.map(x => [link(instUrl('scheme', x.id), x.name, `data-scheme="${e(x.code)}"`), `${e(x.windowFrom)} to ${e(x.windowTo)}`, `${rs(Math.max(x.budgetMinor - x.committedMinor, 0))} of ${rs(x.budgetMinor)}`,
    `${x.received + x.verified + x.awarded}`, `<span data-scheme-status="${e(x.code)}:${x.status}">${statusChip(x.status)}</span>`]);
  const apps = v.applications.map(a => [`${link(instUrl('application', a.id), a.applicant.name, `data-application="${e(a.number)}"`)}<br><small>${e(a.className)} · ${e(v.schemes.find(x => x.code === a.schemeCode)?.name ?? a.schemeCode)}</small>`, `<span data-application-status="${e(a.number)}:${a.status}">${statusChip(a.status)}</span>`,
    a.award ? `${rs(a.award.amountMinor)}${a.disbursedMinor ? ` <small>(paid ${rs(a.disbursedMinor)})</small>` : ''}` : '—']);
  return drawer({ id: 'page-title', title: 'Scholarships', subtitle: `${name}`, close: institutionsUrl, back: institutionsUrl, backLabel: 'Temple institutions', actions: v.can.propose ? button(instUrl('new-scheme'), 'New scheme', 'data-new-scheme') : '',
    body: page('scholarships', v, people, firstWork('scholarships', { me: v.personId, scholarships: v } as Parameters<typeof workFor>[0],
        v.can.propose ? { mine: true, title: 'Set up a scholarship scheme', detail: 'Name, who can apply, the budget and the dates applications are open. It is approved before anyone can apply.', href: instUrl('new-scheme'), label: 'New scheme' }
        : v.can.apply && v.schemes.some(x => x.status === 'approved') ? { mine: true, title: 'Take an application', detail: 'Open the scheme and fill in the student, the school and two documents.', href: instUrl('scheme', v.schemes.find(x => x.status === 'approved')!.id), label: 'Open the scheme' } : null),
      'A scheme is approved by an administrator whose authority covers its budget. Applications need separate verification unless the policy allows the maker to hold both duties. An independent approver decides the award and disbursements are simulated (no live payment rail).')
      + section('Schemes', table({ caption: 'Schemes', head: ['Scheme', 'Applications open', 'Budget left', 'Applications', 'Status'], numeric: [2, 3], attrs: 'data-schemes', rows: schemes, empty: 'No schemes yet.' }))
      + section('Applications', table({ caption: 'Applications', head: ['Student', 'Status', 'Award'], numeric: [2], attrs: 'data-applications', rows: apps, empty: 'No applications yet.' })) });
}
function newSchemeDrawer(v: SV, people: People = {}) {
  return sideDrawer('new-scheme-title', 'New scholarship scheme', 'Approved by a different person before anyone can apply', instUrl('scholarships'), !v.can.propose ? turnBlock({ mine: false, title: 'The supervisor sets up schemes', roles: ['module-supervisor'] }, people)
    : form('/v1/institutional/schemes', 'scheme-propose', hidden('requestKey', key('sch')) + input('code', 'Scheme code', 'required maxlength="24"') + input('name', 'Name', 'required minlength="3" maxlength="120"') + textarea('description', 'Eligibility and purpose', 'required minlength="10" maxlength="600"')
      + input('classes', 'Eligible classes (comma separated)', 'data-rows="classes" required maxlength="200"') + input('budget', 'Budget (₹)', 'required inputmode="decimal"') + input('maxAward', `Largest award (₹, up to ${rs(v.settings.maxAwardMinor)})`, 'required inputmode="decimal"')
      + input('incomeCeiling', `Family income ceiling (₹ a year, up to ${rs(v.settings.incomeCeilingMinor)})`, 'required inputmode="decimal"') + input('windowFrom', 'Applications open', dated('type="date" required')) + input('windowTo', 'Applications close', 'type="date" required'), 'Send for approval')
    + nextHint('the Executive Officer approves it if the budget is within their limit (otherwise the temple administrator). Then the help desk can take applications.', approvers, people));
}
type SD = Awaited<ReturnType<H['scholarships']['scheme']>>;
function schemeDrawer(v: SD, people: People = {}) {
  const x = v.scheme, c = v.can, waitingApps = v.applications.filter(a => a.status === 'received' || a.status === 'verified' || a.status === 'awaiting_approval').length;
  const turn = x.status === 'proposed' ? (c.decide ? turnBlock({ mine: true, title: `Approve ${x.name} with a budget of ${rs(x.budgetMinor)}`, detail: 'Once approved, the help desk can take applications in the window.' }, people)
      : turnBlock({ mine: false, title: 'Waiting for approval', detail: c.decideHeld ? 'You proposed this, or the budget is above what you can approve, so a different person approves it.' : 'An approver who did not propose it decides.', roles: approvers }, people))
    : c.apply ? turnBlock({ mine: true, title: 'Take an application', detail: `Window ${x.windowFrom} to ${x.windowTo}. ${rs(v.remainingMinor)} of the budget is left.` }, people)
    : turnBlock({ mine: false, done: true, title: `${statusWord(x.status)} · ${rs(v.remainingMinor)} of ${rs(x.budgetMinor)} left`, detail: waitingApps ? `${waitingApps} application${waitingApps === 1 ? '' : 's'} in progress below.` : `Window ${x.windowFrom} to ${x.windowTo}.` }, people);
  const decide = x.status === 'proposed' ? (c.decide ? form('/v1/institutional/schemes/decide', 'scheme-approve', hidden('scheme', x.id) + hidden('decision', 'approve') + why('Checked the budget, window and rules'), 'Approve')
    + otherAction('Send it back instead', form('/v1/institutional/schemes/decide', 'scheme-reject', hidden('scheme', x.id) + hidden('decision', 'reject') + whyBack(), 'Send back', true))
    : `<p data-scheme-awaiting class="inst-note">${c.decideHeld ? (x.proposedBy === v.personId ? 'You proposed this; a different approver decides.' : `${aboveLimitWords} <span data-above-limit></span>`) : 'Awaiting a different administrator.'}</p>`) : '';
  const apply = c.apply ? form('/v1/institutional/applications', 'application-create', hidden('requestKey', key('app')) + hidden('scheme', x.id) + input('applicantName', 'Student’s name', 'required minlength="3" maxlength="100"') + input('dob', 'Date of birth', 'type="date" required')
    + input('guardianName', 'Parent or guardian (for a minor)', 'maxlength="100"') + input('guardianPhone', 'Their mobile number', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + consentBox('guardian') + input('school', 'School or college', 'required minlength="3" maxlength="120"')
    + select('className', 'Class', x.classes.map(k => [k, k])) + input('income', 'Family income (₹ a year)', 'required inputmode="decimal"') + [1, 2, 3].map(n => select('docType' + n, 'Document ' + n, [['', n === 3 ? 'None' : 'Choose'], ...pairs(docTypes)]).replace(' required', '') + input('docRef' + n, 'Document ' + n + ' number', 'maxlength="64"')).join(''), 'Save the application')
    + nextHint('a different person checks the documents, then the Executive Officer decides the award.', ['module-supervisor', ...approvers], people) : '';
  const close = c.close ? otherAction('Close the scheme', form('/v1/institutional/schemes/close', 'scheme-close', hidden('scheme', x.id) + input('reason', 'Why it closes', 'minlength="5" maxlength="250" required'), 'Close scheme', true)) : '';
  return sideDrawer('scheme-title', x.name, `Window ${x.windowFrom} to ${x.windowTo} · up to ${rs(x.maxAwardMinor)} each`, instUrl('scholarships'), turn + autoMark(autoHistory(x.history)) + decide + apply
    + `<div class="inst-money"><div><small>Budget</small><b>${rs(x.budgetMinor)}</b></div><div><small>Promised</small><b data-committed>${rs(x.committedMinor)}</b></div><div><small>Left</small><b data-remaining>${rs(v.remainingMinor)}</b></div><div><small>Paid out</small><b>${rs(x.disbursedMinor)}</b></div></div>`
    + section('Applications', table({ caption: 'Applications', head: ['Student', 'Status'], attrs: 'data-scheme-applications', rows: v.applications.map(a => [link(instUrl('application', a.id), a.applicant.name, `data-application="${e(a.number)}"`) + `<br><small>${e(a.number)}</small>`, statusChip(a.status)]), empty: 'None yet.' }))
    + section('Public notice', cardsList(v.cards) + cardAction('scheme', x.id, c.draftCard)) + close
    + facts(`<dl><dt>Status</dt><dd>${statusChip(x.status)}</dd><dt>Largest award</dt><dd>${rs(x.maxAwardMinor)}</dd><dt>Income ceiling</dt><dd>${rs(x.incomeCeilingMinor)}</dd><dt>Classes</dt><dd>${x.classes.map(e).join(', ')}</dd><dt>Reference</dt><dd>${e(x.number)} · ${e(x.code)}</dd></dl>` + trail(v.events, 'data-scheme-events')));
}
type AppV = Awaited<ReturnType<H['scholarships']['application']>>;
function applicationDrawer(v: AppV, people: People = {}) {
  const a = v.application, c = v.can, x = v.scheme, cap = Math.min(x.maxAwardMinor, v.remainingMinor), owed = (a.award?.amountMinor ?? 0) - a.disbursedMinor;
  const awarding = a.status === 'verified' || a.status === 'awaiting_approval';
  const turn = c.verify ? turnBlock({ mine: true, title: 'Check the documents', detail: 'Look at each document listed below, then record what you found.' }, people)
    : a.status === 'received' ? turnBlock({ mine: false, title: 'Waiting for the documents to be checked', detail: 'A different person checks them.', roles: ['module-supervisor', ...approvers] }, people)
    : awarding ? (c.award ? turnBlock({ mine: true, title: `Decide the award (up to ${rs(cap)})`, detail: `${a.applicant.name}, ${a.className}, ${a.school}. Family income ${rs(a.incomeMinor)} a year.` }, people)
      : turnBlock({ mine: false, title: 'Waiting for the award decision', detail: c.awardHeld ? 'You recorded or checked this, or the amount is above what you can approve, so another person decides.' : 'An approver decides the award.', roles: approvers }, people))
    : c.disburse ? turnBlock({ mine: true, title: `Pay out ${rs(owed)}`, detail: 'Record the transfer or cheque once it is made.' }, people)
    : a.award && owed > 0 ? turnBlock({ mine: false, title: `${rs(owed)} is still to be paid out`, detail: 'The accountant pays it and records it.', roles: ['accountant'] }, people)
    : turnBlock({ mine: false, done: true, title: statusWord(a.status), detail: a.award ? `Awarded ${rs(a.award.amountMinor)}, paid ${rs(a.disbursedMinor)}.` : 'Nothing more to do.' }, people);
  const verify = c.verify ? form('/v1/institutional/applications/verify', 'application-verify', hidden('application', a.id) + select('outcome', 'Documents', [['verified', 'All correct'], ['rejected', 'Not correct']], 'verified') + input('note', 'What you checked', 'minlength="5" maxlength="250" required value="Checked the documents against the originals"'), 'Save the check')
    + nextHint('the Executive Officer decides the award.', approvers, people)
    : a.status === 'received' ? '<p data-verify-awaiting class="inst-note">A different person verifies the documents.</p>' : '';
  const award = awarding ? (c.award ? form('/v1/institutional/applications/award', 'application-award', hidden('application', a.id) + input('amount', `Award (₹, up to ${rs(cap)})`, `required inputmode="decimal" value="${amount(cap)}"`)
    + select('payee', 'Pay to', pairs(payeeLabels)) + why('Eligible under the scheme rules'), 'Award')
    + otherAction('Decline instead', form('/v1/institutional/applications/award', 'application-decline', hidden('application', a.id) + hidden('decision', 'decline') + input('reason', 'Why it is declined', 'minlength="5" maxlength="250" required'), 'Decline', true))
    + nextHint('the accountant pays it out.', ['accountant'], people)
    : `<p data-award-awaiting class="inst-note">${c.awardHeld ? 'You recorded or verified this, or your authority does not cover the amount; another administrator awards it.' : 'Awaiting an administrator.'}</p>`) : '';
  const disburse = c.disburse ? form('/v1/institutional/applications/disburse', 'application-disburse', hidden('application', a.id) + input('amount', `Amount (₹, up to ${rs(owed)})`, `required inputmode="decimal" value="${amount(Math.max(owed, 0))}"`)
    + select('mode', 'How it is paid', pairs([['bank-transfer', 'Bank transfer (simulated)'], ['cheque', 'Cheque']])) + input('reference', 'Cheque number (not for a transfer)', 'maxlength="64"'), 'Record payment') : '';
  return sideDrawer('application-title', a.applicant.name, `${x.name} · ${a.className}`, instUrl('scheme', a.schemeId), turn + verify + award + disburse
    + `<dl><dt>Status</dt><dd data-application-state="${a.status}">${statusChip(a.status)}</dd>${a.applicant.guardianName ? `<dt>Guardian</dt><dd>${e(a.applicant.guardianName)}</dd>` : ''}<dt>School</dt><dd>${e(a.school)}</dd><dt>Family income</dt><dd>${rs(a.incomeMinor)} a year</dd><dt>Documents</dt><dd>${a.docs.map(d => e(label(pairs(docTypes), d.type)) + ' · ' + e(d.ref)).join('<br>')}</dd>`
    + (a.award ? `<dt>Awarded</dt><dd data-awarded>${rs(a.award.amountMinor)} to ${e(label(pairs(payeeLabels), a.award.payee))} (by ${e(nameOf(people, a.award.by))})</dd><dt>Paid out</dt><dd data-disbursed>${rs(a.disbursedMinor)}</dd>` : '') + '</dl>'
    + (a.verificationSkipped ? '<p class="inst-note">Document check skipped because the person who recorded it also checks documents. A different approver must decide.</p>' : '')
    + facts(`<p>Reference ${e(a.number)} · scheme ${e(a.schemeNumber)}</p>` + section('Payments out', table({ caption: 'Disbursements', head: ['Number', 'Amount', 'Mode', 'Reference'], numeric: [1], attrs: 'data-disbursements', rows: a.disbursements.map(d => [e(d.number), rs(d.amountMinor), e(d.mode), e(d.reference) + ' <small>(simulated)</small>']), empty: 'None.' }))
      + historyList(a.history) + trail(v.events, 'data-application-events')));
}
// ---------------------------------------------------------------------------------------------------------------------------------------------
// Affiliated institutions
type AffV = Awaited<ReturnType<H['content']['affiliates']>>;
function affiliatesPage(v: AffV, name: string, people: People = {}) {
  const rows = v.affiliates.map(a => [`${link(instUrl('affiliate', a.id), a.name, `data-affiliate="${e(a.code)}"`)}<br><small>${e(label(v.kinds, a.kind))} · ${e(label(v.operators, a.operatedBy))}</small>`,
    a.reviewDue ? `${e(a.reviewDue)}${a.overdue ? ' ' + chip('overdue', 'danger') : ''}` : '—',
    `<span data-affiliate-status="${e(a.code)}:${a.status}">${statusChip(a.status)}</span>${a.linkCheck && a.linkCheck.result !== 'ok' ? ` <span data-link-check="${e(a.code)}:${a.linkCheck.result}">${chip('link not working', 'danger')}</span>` : a.linkCheck ? `<span data-link-check="${e(a.code)}:${a.linkCheck.result}" hidden></span>` : ''}${a.card === 'published' ? ' <small>on the public page</small>' : ''}`]);
  return drawer({ id: 'page-title', title: 'Partner hospitals and charities', subtitle: `Affiliated institutions · ${name}`, close: institutionsUrl, back: institutionsUrl, backLabel: 'Temple institutions', actions: v.can.create ? button(instUrl('new-affiliate'), 'Add an institution', 'data-new-affiliate') : '',
    body: page('affiliates', v, people, firstWork('affiliates', { me: v.personId, affiliates: v } as Parameters<typeof workFor>[0],
        v.can.create ? { mine: true, title: 'Add a partner hospital or charity', detail: 'Its name, its own website (https) and what it offers. No patient details are ever entered here.', href: instUrl('new-affiliate'), label: 'Add an institution' } : null),
      'The public page only links out to the institution\'s own site. Clinical records stay in the designated health system: any clinical field is refused. A different person reviews each record, again every few months.')
      + section('Institutions', table({ caption: 'Affiliated institutions', head: ['Institution', 'Next review', 'Status'], attrs: 'data-affiliates', rows, empty: 'None yet.' })) });
}
function affiliateForm(v: AffV, a?: AffV['affiliates'][number]) {
  return form('/v1/institutional/affiliates', a ? 'affiliate-update' : 'affiliate-create', (a ? hidden('affiliate', a.id) : hidden('requestKey', key('aff')) + input('code', 'Code', 'required maxlength="24"')) + input('name', 'Name', `required minlength="3" maxlength="120" value="${e(a?.name ?? '')}"`)
    + select('kind', 'Kind', v.kinds, a?.kind) + select('operatedBy', 'Operated by', v.operators, a?.operatedBy) + input('registrationRef', 'Registration reference', `maxlength="64" value="${e(a?.registrationRef ?? '')}"`) + input('linkUrl', 'Public link (https)', `required maxlength="300" value="${e(a?.linkUrl ?? '')}"`)
    + input('services', 'Services (non-clinical, comma separated)', `data-rows="services" required maxlength="300" value="${e(a?.services.join(', ') ?? '')}"`) + textarea('summary_kn', 'Summary in Kannada', 'required minlength="10" maxlength="600"', a?.summary.kn) + textarea('summary_en', 'Summary in English', 'required minlength="10" maxlength="600"', a?.summary.en)
    + input('contactPhone', 'Public enquiry number (optional)', `maxlength="20" value="${e(a?.contactPhone ?? '')}"`), a ? 'Save changes (needs review again)' : 'Add institution');
}
function newAffiliateDrawer(v: AffV, people: People = {}) { return sideDrawer('new-affiliate-title', 'Add an institution', 'A hospital, dispensary, school or charity', instUrl('affiliates'), v.can.create ? affiliateForm(v) + nextHint('a different person reviews it before it shows on the public page.', approvers, people) : turnBlock({ mine: false, title: 'The supervisor adds institutions', roles: ['module-supervisor'] }, people)); }
type AffD = Awaited<ReturnType<H['content']['affiliate']>>;
function affiliateDrawer(v: AffD, all: AffV, people: People = {}) {
  const a = v.affiliate, c = v.can, listed = all.affiliates.find(x => x.id === a.id);
  const turn = a.status === 'withdrawn' ? turnBlock({ mine: false, done: true, title: 'Withdrawn', detail: 'It no longer shows on the public page.' }, people)
    : c.review ? turnBlock({ mine: true, title: 'Review the record', detail: 'Check the name, the link and the services, then approve it.' }, people)
    : c.reviewHeld ? turnBlock({ mine: false, title: 'Waiting for review', detail: 'You added this, so a different person reviews it.', roles: approvers }, people)
    : turnBlock({ mine: false, done: true, title: statusWord(a.status), detail: a.reviewDue ? `Next review due ${a.reviewDue}.` : '' }, people);
  const check = c.check ? form('/v1/institutional/affiliates/check', 'affiliate-check', hidden('affiliate', a.id), 'Check the link (simulated)', true) : '';
  const review = a.status !== 'withdrawn' ? (c.review ? form('/v1/institutional/affiliates/review', 'affiliate-review', hidden('affiliate', a.id) + hidden('decision', 'approve') + why('Checked the name, link and services'), 'Approve record')
    : `<p data-review-awaiting class="inst-note">${c.reviewHeld ? 'You added this; a different approver reviews it.' : 'Awaiting a different administrator.'}</p>`) : '';
  const withdraw = c.withdraw ? otherAction('Withdraw it', form('/v1/institutional/affiliates/withdraw', 'affiliate-withdraw', hidden('affiliate', a.id) + input('reason', 'Why it is withdrawn', 'minlength="5" maxlength="250" required'), 'Withdraw', true)) : '';
  return sideDrawer('affiliate-title', a.name, `${a.operatedBy} · ${a.services.join(', ')}`, instUrl('affiliates'), turn + autoMark(autoHistory(a.history)) + review + check
    + `<dl><dt>Public link</dt><dd>${e(a.linkUrl)}</dd><dt>Services</dt><dd>${a.services.map(e).join(', ')}</dd><dt>Next review</dt><dd>${e(a.reviewDue ?? '—')}</dd>${a.linkCheck ? `<dt>Last link check</dt><dd>${e(a.linkCheck.result)} · ${e(a.linkCheck.note)}</dd>` : ''}</dl>`
    + (c.update && listed ? otherAction('Change the details', affiliateForm(all, listed)) : '') + section('Public notice', cardsList(v.cards) + cardAction('affiliate', a.id, c.draftCard)) + withdraw
    + facts(`<dl><dt>Status</dt><dd>${statusChip(a.status)}</dd><dt>Registration</dt><dd>${e(a.registrationRef ?? '—')}</dd><dt>Reference</dt><dd>${e(a.number)} · ${e(a.code)}</dd></dl>` + trail(v.events, 'data-affiliate-events')));
}
// ---------------------------------------------------------------------------------------------------------------------------------------------
// Public cards
type CardsV = Awaited<ReturnType<H['institutional']['cards']>>;
function cardsPage(v: CardsV, name: string, people: People = {}) {
  const rows = v.cards.map(c => [`${link(instUrl('card', c.id), c.number + ' r' + c.revision, `data-card="${e(c.number)}"`)}<br><small>${e(c.sourceKind)} ${e(c.sourceNumber)}</small>`, e(c.texts.en?.title ?? c.texts.kn?.title ?? ''), `<span data-card-status="${e(c.number)}:${c.status}">${statusChip(c.status)}</span>`,
    c.withdrawn ? `<small>${e(c.withdrawn.reason)}</small>` : '']);
  return drawer({ id: 'page-title', title: 'Public notices', subtitle: `Public cards · ${name}`, close: institutionsUrl, back: institutionsUrl, backLabel: 'Temple institutions',
    body: `<p class="inst-lead">Short notices about programmes, books, classes, schemes and partner institutions, in Kannada and English. One person prepares a notice, another publishes it.</p>`
      + needHelp(people) + more('More details: how notices work', '<p class="note">The public page shows only published cards. A card is prepared by one person and published by another, in both languages. Changing or withdrawing what it describes withdraws the card until it is approved again.</p>')
      + section('Cards', table({ caption: 'Public cards', head: ['Notice', 'Title', 'Status', 'Note'], attrs: 'data-cards', rows, empty: 'No cards yet. Open a programme, publication, course, scheme or institution to prepare one.' })) });
}
function newCardDrawer(v: CardsV, kind: string, source: string, people: People = {}) {
  return sideDrawer('new-card-title', 'Prepare a public card', `${kind} · text in both languages`, instUrl('cards'), !v.can.author ? turnBlock({ mine: false, title: 'The supervisor prepares notices', roles: ['module-supervisor'] }, people)
    : form('/v1/institutional/cards', 'card-draft', hidden('requestKey', key('crd')) + hidden('source.kind', kind) + hidden('source.id', source) + input('title_kn', 'Title in Kannada', 'required minlength="3" maxlength="120"') + textarea('summary_kn', 'Summary in Kannada', 'required minlength="10" maxlength="600"')
      + input('title_en', 'Title in English', 'required minlength="3" maxlength="120"') + textarea('summary_en', 'Summary in English', 'required minlength="10" maxlength="600"'), 'Send for publishing')
    + nextHint('the Executive Officer reads it and publishes it on the public page.', approvers, people));
}
function cardDrawer(v: CardsV, id: string, people: People = {}) {
  const c = v.cards.find(x => x.id === id);
  if (!c) return null;
  const me = v.personId, canPublish = c.status === 'draft' && v.can.publish && c.authoredBy !== me;
  const turn = c.status === 'draft' ? (canPublish ? turnBlock({ mine: true, title: 'Read it and publish it', detail: `Prepared by ${nameOf(people, c.authoredBy)}. It shows on the public page as soon as you publish.` }, people)
      : turnBlock({ mine: false, title: 'Waiting to be published', detail: c.authoredBy === me ? 'You prepared it, so a different person publishes it.' : 'A person with publishing power publishes it.', roles: approvers }, people))
    : turnBlock({ mine: false, done: true, title: c.status === 'published' ? 'On the public page' : statusWord(c.status), detail: c.withdrawn ? c.withdrawn.reason : '' }, people);
  const publish = c.status === 'draft' ? (canPublish ? form('/v1/institutional/cards/publish', 'card-publish', hidden('card', c.id), 'Publish') : `<p data-publish-awaiting class="inst-note">${c.authoredBy === me ? 'You prepared this card; a different person publishes it.' : 'Awaiting a person with publishing power.'}</p>`) : '';
  const withdraw = (c.status === 'published' || c.status === 'draft') && v.can.author ? otherAction('Withdraw it', form('/v1/institutional/cards/withdraw', 'card-withdraw', hidden('card', c.id) + input('reason', 'Why it is withdrawn', 'minlength="5" maxlength="250" required'), 'Withdraw', true)) : '';
  return sideDrawer('card-title', c.texts.en?.title ?? c.texts.kn?.title ?? c.number, `Public notice · ${c.sourceKind} ${c.sourceNumber}`, instUrl('cards'), turn
    + (['kn', 'en'] as const).map(l => c.texts[l] ? `<div class="inst-card-text"><span class="path-eyebrow">${l === 'kn' ? 'Kannada' : 'English'}</span><p><strong>${e(c.texts[l]!.title)}</strong></p><p>${e(c.texts[l]!.summary)}</p></div>` : '').join('') + publish + withdraw
    + facts(`<dl><dt>Status</dt><dd>${statusChip(c.status)}</dd><dt>Prepared by</dt><dd>${e(nameOf(people, c.authoredBy))}</dd>${c.publishedBy ? `<dt>Published by</dt><dd>${e(nameOf(people, c.publishedBy))}</dd>` : ''}${c.withdrawn ? `<dt>Withdrawn</dt><dd data-card-withdrawn>${e(c.withdrawn.reason)}${c.withdrawn.automatic ? ' (automatic)' : ''}</dd>` : ''}<dt>Reference</dt><dd>${e(c.number)} · revision ${c.revision}</dd></dl>`));
}
// ---------------------------------------------------------------------------------------------------------------------------------------------
// Router
const optional = async <T>(run: () => Promise<T>) => { try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 403)) return null; throw error; } };
const capOfRoute: Record<string, Capability | 'hub' | 'cards'> = { mantapa: 'mantapa', hall: 'mantapa', 'new-hall': 'mantapa', programme: 'mantapa', 'new-programme': 'mantapa', publications: 'publications', publication: 'publications', 'new-publication': 'publications',
  education: 'education', course: 'education', 'new-course': 'education', goshala: 'goshala', animal: 'goshala', 'new-animal': 'goshala', feed: 'goshala', sponsor: 'goshala', scholarships: 'scholarships', scheme: 'scholarships', application: 'scholarships', 'new-scheme': 'scholarships',
  affiliates: 'affiliates', affiliate: 'affiliates', 'new-affiliate': 'affiliates', cards: 'cards', card: 'cards', 'new-card': 'cards' };
// The hub's work list reads the same overviews the service pages load (only for services that are open).
// Exported for the staff desk (src/workload.ts): the same list as the institutions home.
export async function homeWork(h: H, session: string, v: Ov) {
  const on = (c: Capability) => v.capabilities.some(x => x.id === c && x.state === 'active');
  const get = <T>(c: Capability | null, run: () => Promise<T>) => c && !on(c) ? Promise.resolve(undefined) : run().catch(() => undefined);
  const [mantapa, publications, education, goshala, scholarships, affiliates, cards] = await Promise.all([get('mantapa', () => h.mantapa.overview(session, {})), get('publications', () => h.content.publications(session)),
    get('education', () => h.education.overview(session)), get('goshala', () => h.goshala.overview(session)), get('scholarships', () => h.scholarships.overview(session)),
    get('affiliates', () => h.content.affiliates(session)), get(null, () => h.institutional.cards(session))]);
  // Certificates waiting for approval: read from the open classes the viewer may approve for (or proposed themselves).
  const certificates: NonNullable<Parameters<typeof workFor>[0]['certificates']> = [];
  if (education && (education.can.certify || education.can.create)) for (const c of education.courses.filter(x => x.status === 'open' && x.enrolled)) {
    const d = await h.education.course(session, c.id).catch(() => undefined);
    const waiting = d?.roster.filter(r => r.certificate?.status === 'proposed') ?? [];
    if (waiting.length) certificates.push({ course: c.id, title: c.title, count: waiting.length, by: waiting[0]?.certificate?.proposedBy });
  }
  return workFor({ me: v.personId, mantapa, publications, education, goshala, scholarships, affiliates, cards, certificates } as Parameters<typeof workFor>[0]);
}
export async function institutionalTemplePage(h: H, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), who: Who = noPeople): Promise<Routed> {
  const people = await who([...instRoles]).catch(() => ({}));
  if (!b) { const v = await h.institutional.overview(session); return { main: hubPage(v, name, await homeWork(h, session, v), people) }; }
  const cap = capOfRoute[b];
  if (!cap) return null;
  // Every screen of the module is a page of its own (menu: Today, then one page per service); the forms are the ones the drawers held.
  const flat = (main: Panel) => drawer({ ...main.options, body: stripDrawerLinks(main.options.body), actions: main.options.actions ? stripDrawerLinks(main.options.actions) : undefined, backLabel: 'Temple institutions today' });
  const label = cap === 'cards' ? 'Public notices' : cap === 'hub' ? 'Temple institutions' : services[cap].name;
  let work = '';
  const asPage = (d: Panel, kind: string, record?: string) => drawer({ ...d.options, back: d.options.close, backLabel: label, body: pageBody(work + d.options.body, kind) });
  const withWork = async (href: string) => { const v = await h.institutional.overview(session); work = institutionPageWork(await homeWork(h, session, v), people, href); };
  if (cap === 'mantapa') {
    const v = await h.mantapa.overview(session, { from: query.get('from'), to: query.get('to') }), main = flat(mantapaPage(v, name, people));
    if (b === 'mantapa') return { main };
    if (b === 'new-hall') return { main: asPage(newHallDrawer(v, people), 'new-hall') };
    if (b === 'new-programme') return { main: asPage(newProgrammeDrawer(v, query.get('hall') ?? undefined, people), 'new-programme') };
    if (b === 'hall' && c) { const d = await optional(() => h.mantapa.hall(session, c)); if (!d) return null; await withWork(instUrl('hall', c)); return { main: asPage(hallDrawer(d, people), 'hall') }; }
    if (b === 'programme' && c) { const d = await optional(() => h.mantapa.programme(session, c)); if (!d) return null; await withWork(instUrl('programme', c)); return { main: asPage(programmeDrawer(d, people), 'programme') }; }
  }
  if (cap === 'publications') {
    const v = await h.content.publications(session), main = flat(publicationsPage(v, name, people));
    if (b === 'publications') return { main };
    if (b === 'new-publication') return { main: asPage(newPublicationDrawer(v, people), 'new-publication') };
    if (b === 'publication' && c) { const d = await optional(() => h.content.publication(session, c)); if (!d) return null; await withWork(instUrl('publication', c)); return { main: asPage(publicationDrawer(d, people), 'publication'), scripts: batch10Scripts }; }
  }
  if (cap === 'education') {
    const v = await h.education.overview(session), main = flat(educationPage(v, name, people));
    if (b === 'education') return { main };
    if (b === 'new-course') return { main: asPage(newCourseDrawer(v, people), 'new-course') };
    if (b === 'course' && c) { const d = await optional(() => h.education.course(session, c)); if (!d) return null; await withWork(instUrl('course', c)); return { main: asPage(courseDrawer(d, people), 'course') }; }
  }
  if (cap === 'goshala') {
    const v = await h.goshala.overview(session), main = flat(goshalaPage(v, name, people));
    if (b === 'goshala') return { main };
    if (b === 'new-animal') return { main: asPage(newAnimalDrawer(v, people), 'new-animal') };
    if (b === 'feed') return { main: asPage(feedDrawer(v, people), 'feed') };
    if (b === 'sponsor') return { main: asPage(sponsorDrawer(v, people), 'sponsor') };
    if (b === 'animal' && c) { const d = await optional(() => h.goshala.animal(session, c)); if (!d) return null; await withWork(instUrl('animal', c)); return { main: asPage(animalDrawer(d, people), 'animal') }; }
  }
  if (cap === 'scholarships') {
    const v = await h.scholarships.overview(session), main = flat(scholarshipsPage(v, name, people));
    if (b === 'scholarships') return { main };
    if (b === 'new-scheme') return { main: asPage(newSchemeDrawer(v, people), 'new-scheme') };
    if (b === 'scheme' && c) { const d = await optional(() => h.scholarships.scheme(session, c)); if (!d) return null; await withWork(instUrl('scheme', c)); return { main: asPage(schemeDrawer(d, people), 'scheme') }; }
    if (b === 'application' && c) { const d = await optional(() => h.scholarships.application(session, c)); if (!d) return null; await withWork(instUrl('application', c)); return { main: asPage(applicationDrawer(d, people), 'application') }; }
  }
  if (cap === 'affiliates') {
    const v = await h.content.affiliates(session), main = flat(affiliatesPage(v, name, people));
    if (b === 'affiliates') return { main };
    if (b === 'new-affiliate') return { main: asPage(newAffiliateDrawer(v, people), 'new-affiliate') };
    if (b === 'affiliate' && c) { const d = await optional(() => h.content.affiliate(session, c)); if (!d) return null; await withWork(instUrl('affiliate', c)); return { main: asPage(affiliateDrawer(d, v, people), 'affiliate') }; }
  }
  if (cap === 'cards') {
    const v = await h.institutional.cards(session), main = flat(cardsPage(v, name, people));
    if (b === 'cards') return { main };
    if (b === 'new-card') return { main: asPage(newCardDrawer(v, query.get('kind') ?? '', query.get('source') ?? '', people), 'new-card') };
    if (b === 'card' && c) { const d = cardDrawer(v, c, people); if (!d) return null; await withWork(instUrl('card', c)); return { main: asPage(d, 'card') }; }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry: read-only oversight, capability enablement (two Ministry people) and the IN rules.
// Guided Ministry layer: one card per pending switch-on or pause, with the approval in place (same form and endpoint as the table below).
const changeWords = (to: string) => to === 'active' ? 'Switch on' : to === 'suspended' ? 'Pause' : to === 'retired' ? 'Close' : to;
function ministryCards(v: Ministry, people: People) {
  const items = v.rows.flatMap(r => v.capabilities.flatMap(c => {
    const ch = r.pending[c.id] as { id: string; from: string; to: string; proposedBy: string } | undefined;
    if (!ch) return [];
    const what = `${changeWords(ch.to)} ${services[c.id as Capability]?.name ?? c.label} at ${r.temple.name}`;
    const mine = v.canDecide && ch.proposedBy !== v.personId;
    return [`<article class="ministry-card inst-ministry-card" data-inst-ministry="${mine ? 'mine' : 'waiting'}"><span class="path-eyebrow">${mine ? 'Your turn' : 'Waiting on'}</span><h3>${e(what)}</h3>`
      + `<p>Asked by ${e(nameOf(people, ch.proposedBy))}. ${ch.to === 'active' ? 'Once approved, the temple can start recording and publishing for this service.' : 'Once approved, the temple stops recording for this service.'}</p>`
      + (mine ? form('/v1/hospitality/module/decide', 'institution-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + why(`Checked the request from ${r.temple.name}`), 'Approve')
        : `<div class="person-grid">${peopleCards(people, ['registry-approver'], 'Approver')}</div>`) + '</article>'];
  }));
  if (!items.length) return v.canPropose || v.canDecide ? `<section class="eticket-path inst-guide" data-inst-ministry-empty><span class="path-kicker">Temple institutions</span><p class="path-lead">Nothing is waiting for you.</p><p>To switch a service on, pause or close it for a temple, use the table “Switch services on or off” below. A second Ministry person approves it.</p></section>` : '';
  return `<section class="eticket-path inst-guide"><span class="path-kicker">Waiting for a decision</span><p class="path-lead">${items.length === 1 ? 'One change is waiting.' : items.length + ' changes are waiting.'}</p><div class="inst-ministry-cards">${items.join('')}</div></section>`;
}
function ministryPage(v: Ministry, people: People = {}) {
  const rows = v.rows.map(r => [`${link(ministryInstitutionTempleUrl(r.temple.id), r.temple.name, `data-ministry-institution="${e(r.temple.id)}"`)}<br><small>${e(r.temple.registryCode)} · ${e(r.temple.jurisdiction)}</small>`,
    ...v.capabilities.map(c => `<span data-ministry-capability="${e(r.temple.id)}:${e(c.id)}:${e(r.modules[c.id as Capability])}">${stateChip(r.modules[c.id as Capability])}</span>`)]);
  const changes = v.canPropose || v.canDecide ? section('Switch services on or off (two Ministry people)', table({ caption: 'Capability per temple', head: ['Temple', 'Service', 'Now', 'Change'], attrs: 'data-ministry-institution-modules',
    rows: v.rows.flatMap(r => v.capabilities.map(c => {
      const state = r.modules[c.id as Capability], ch = r.pending[c.id] as { id: string; from: string; to: string; proposedBy: string } | undefined;
      const next = state === 'active' ? [['suspended', 'Pause'], ['retired', 'Close']] : [['active', 'Switch on']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'institution-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + why('Checked the request'), 'Approve: ' + changeWords(ch.to).toLowerCase())
        : `<span data-module-pending>${e(changeWords(ch.to))} asked by ${e(nameOf(people, ch.proposedBy))}; a different approver for this district decides</span>`)
        : v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', 'institution-module-propose', hidden('temple', r.temple.id) + hidden('module', c.id) + select('state', 'Change to', next as [string, string][]) + input('reason', 'Why', 'minlength="5" maxlength="250" required placeholder="For example: the temple asked for it"'), 'Send for approval') : '';
      return [e(r.temple.name), e(services[c.id as Capability]?.name ?? c.label), `<span title="${e(state)}">${e(stateWords(state))}</span>`, action];
    })), empty: 'No temples in your scope.' })) : '';
  const missing = [...new Set(v.rows.flatMap(r => r.rulesMissing))].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  return drawer({ id: 'page-title', title: 'Temple institutions', subtitle: `Hall bookings, books, classes, goshala, scholarships, partner hospitals · ${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryInstitutionRulesUrl}${(v.scope.jurisdiction ?? v.rows[0]?.temple.jurisdiction) ? '?jurisdiction=' + encodeURIComponent((v.scope.jurisdiction ?? v.rows[0]?.temple.jurisdiction)!) : ''}" data-ministry-institution-rules>Rules for these services</a>`,
    body: ministryCards(v, people) + '<p class="note">Read only. Which capabilities are active at each temple in your scope, and aggregate counts and amounts. Names, contact details, student and applicant records, texts and clinical information never appear here.</p>'
      + `<p class="note" data-institutional-rules-pending="${missing.length}">Rules without a departmental decision in your scope: ${e(missing.join(', ')) || 'none'}. Production use stays blocked until all are decided.</p>`
      + section('Temples', table({ caption: 'Services by temple', head: ['Temple', ...v.capabilities.map(c => services[c.id as Capability]?.name ?? c.label)], attrs: 'data-ministry-institutions', rows, empty: 'No temples in your scope.' })) + changes });
}
type MT = Awaited<ReturnType<H['institutional']['ministryTemple']>>;
// Plain words for the aggregate keys (amount keys end in Minor; the figures themselves are unchanged).
const figWord = (k: string) => { const w = k.replace(/Minor$/, '').replace(/([A-Z])/g, ' $1').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); };
function ministryTempleDrawer(t: MT) {
  const f = (obj: Record<string, number>, money: string[] = []) => `<dl>${Object.entries(obj).map(([k, n]) => `<dt>${e(figWord(k))}</dt><dd data-fig="${e(k)}">${money.includes(k) ? rs(n) : n}</dd>`).join('')}</dl>`;
  return drawer({ id: 'ministry-institution-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${t.temple.jurisdiction} · read only`, close: ministryInstitutionsUrl,
    body: section('Hall bookings', f(t.mantapa, ['collectedMinor', 'refundDueMinor'])) + section('Temple books and media', f(t.publications)) + section('Classes', f(t.education)) + section('Goshala', f(t.goshala, ['sponsorshipsMinor']))
      + section('Scholarships', f(t.scholarships, ['budgetMinor', 'committedMinor', 'disbursedMinor'])) + section('Partner hospitals and charities', f(t.affiliates)) + section('Public notices', f(t.cards)) });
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
      + `<form class="filters filters-inline" method="get" action="${ministryInstitutionRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show district</button></form>`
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
export async function institutionalMinistryPage(h: H & { rules: PilotRules }, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), who: Who = noPeople): Promise<Routed> {
  // Registry operators and approvers without an oversight permission reach the rules only.
  const v = await h.institutional.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const people = v ? await who(['registry-operator', 'registry-approver']).catch(() => ({})) : {};
  const raw = v ? ministryPage(v, people) : drawer({ id: 'page-title', title: 'Temple institutions', subtitle: 'Rules for these services', close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryInstitutionRulesUrl}" data-ministry-institution-rules>Rules for these services</a>`, body: '<p class="note">Your assignment does not include oversight of temple institutions; you can work on the rules.</p>' });
  // Every Ministry screen is a page of its own; `panel` keeps the drawer for the Ministry admin console (src/http.ts, task=institutions).
  const main = drawer({ ...raw.options, body: stripDrawerLinks(raw.options.body), actions: raw.options.actions ? stripDrawerLinks(raw.options.actions) : raw.options.actions });
  const asPage = (d: Panel, kind: string, to = ministryInstitutionsUrl, toLabel = 'Temple institutions') => drawer({ ...d.options, close: to, back: to, backLabel: toLabel, body: pageBody(d.options.body, kind) });
  if (!v && b === 'temples') return null;
  if (!b) return { main, panel: raw };
  if (b === 'temples' && c) { const d = ministryTempleDrawer(await h.institutional.ministryTemple(session, c)); return { main: asPage(d, 'ministry-temple'), panel: d }; }
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'IN' });
    if (!c) { const d = rulesDrawer(rv); return { main: asPage(d, 'ministry-rules'), panel: d }; }
    if (rv.rules.some(r => r.id === c)) { const d = ruleDrawer(rv, c); return { main: asPage(d, 'ministry-rule', ministryInstitutionRulesUrl + '?jurisdiction=' + encodeURIComponent(rv.scope.jurisdiction)), panel: d }; }
  }
  return null;
}
void dayOf;
