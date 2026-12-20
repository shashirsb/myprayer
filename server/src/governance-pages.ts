// Module 17 screens (Staff & Governance). Temple: /temple/governance (committee or administrator, resolutions with voting and signing, orders and
// directions with compliance, audit objections, the temple's view of cases) and /temple/staffing (organization, delegations, workers and
// volunteers, shifts and attendance, payroll export, budgets). Ministry: /ministry/governance (oversight per temple, the officer's case work,
// court orders, inspections and the department's decisions). Every action goes through the services, which authorize, scope and audit it;
// these pages only decide what to show. Right drawers hold the forms and details.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { caseHolders, caseNo, cardList, rolesWith, currentStop, directory, nameOf, needHelp, peopleCards, permissionWords, personInline, personOptions, personPicker, roleName, setupCard, setupStops, statusText, taskCard } from './governance-path.ts';
import type { Directory, SetupInput } from './governance-path.ts';
import type { People } from './eticket-path.ts';
import { caseKindLabels, courtKindLabels, findingCategoryLabels, outcomeLabels, resolutionKindLabels, severityLabels, workerCategoryLabels } from './governance-policy.ts';
import { districtName } from './district-name.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
// A state or district shown by name: a plain id such as syn-dist-1 or karnataka-north reads as "District 1" / "Karnataka north".
export function placeName(id: string) {
  const w = id.replace(/^syn-/, '').replace(/^dist-(\d+)$/, 'District $1').replace(/^state$/, 'State').replace(/-/g, ' ').trim();
  return w.charAt(0).toUpperCase() + w.slice(1);
}
export const governanceUrl = '/temple/governance';
export const staffingUrl = '/temple/staffing';
export const ministryGovernanceUrl = '/ministry/governance';
const lbl = (labels: [string, string][], v: string) => labels.find(([k]) => k === v)?.[1] ?? v;
const area = (name: string, label: string, hint = '', required = true) => `<label>${e(label)} <textarea name="${e(name)}" ${['members', 'directions', 'lines', 'findings', 'steps', 'results'].includes(name) ? 'data-rows="' + (name === 'lines' ? 'budget' : name) + '"' : ''} rows="3" ${required ? 'required ' : ''}placeholder="${e(hint)}"></textarea></label>`;
const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const k = (p: string) => hidden('requestKey', key(p));
const status = (s: string) => chip(s.replaceAll('_', ' '), ['active', 'approved', 'effective', 'verified', 'closed', 'issued', 'passed', 'decided', 'in-force', 'published', 'present'].includes(s) ? 'ok' : ['overdue', 'revoked', 'rejected', 'failed', 'absent', 'stayed'].includes(s) ? 'danger' : 'neutral');
const optional = async <T>(run: () => Promise<T>): Promise<T | null> => run().catch(error => { if (error instanceof AccessError && error.status === 404) return null; throw error; });
const kvs = (rows: [string, string][]) => `<dl>${rows.map(([a, b]) => `<dt>${e(a)}</dt><dd>${b}</dd>`).join('')}</dl>`;
const link = (href: string, text: string, attr = '') => `<a data-opens-drawer href="${e(href)}" ${attr}>${e(text)}</a>`;
const button = (href: string, text: string, attr = '', secondary = true) => `<a class="button${secondary ? ' btn-secondary' : ''}" data-opens-drawer href="${e(href)}" ${attr}>${e(text)}</a> `;
const panel = (id: string, title: string, subtitle: string, close: string, body: string) => drawer({ id, title, subtitle, close, body });
const history = (rows: { at: string; by: string; action: string }[], ui: Ui = {}) => table({ caption: 'History', head: ['When', 'By', 'What'], rows: rows.map(h => [e(ist(h.at)), e(nameOf(ui.dir, h.by)), e(h.action.replaceAll('_', ' '))]), empty: '' });
// What the page knows about the viewer and the people around them (read-only roster lookups made by src/http.ts). Without it every
// screen renders as before: ids in place of names, text boxes in place of person pickers.
export type Ui = { dir?: Directory; role?: string; permissions?: string[]; eoFinal?: boolean; templePeople?: (institution: string) => Promise<People> };
export { directory };
type StaffLite = { org: { kind: string }[]; workers: { status: string }[]; shifts: { status: string }[]; budgets: { status: string }[] } | null;
function setupInput(gov: { committee: { live?: boolean; number: string; members: { personId: string; seat: string }[] } | null; appointment: { personId: string } | null; cases: { kind: string; status: string; number: string; subject: string }[] }, staff: StaffLite): SetupInput {
  return { committee: gov.committee, appointment: gov.appointment, cases: gov.cases,
    staff: staff ? { positions: staff.org.filter(o => o.kind === 'position').length, workers: Math.max(staff.workers.filter(w => w.status === 'active').length, staff.org.filter(o => o.kind === 'position' && (o as { holder?: unknown }).holder).length),
      shiftsPublished: staff.shifts.filter(x => x.status !== 'draft' && x.status !== 'cancelled').length, shiftsDraft: staff.shifts.filter(x => x.status === 'draft').length,
      budgetApproved: staff.budgets.some(x => x.status === 'approved'), budgetProposed: staff.budgets.some(x => x.status === 'proposed') } : null };
}
// The "Set up governance and staff" path leads the page until every stop is done; the page as it was stays under "More details".
function withSetup(body: string, input: SetupInput, ui: Ui) {
  if (!ui.role || !input.staff) return { body, done: true };
  const stops = setupStops(input, { role: ui.role, permissions: ui.permissions ?? [], eoFinal: !!ui.eoFinal }, ui.dir?.people ?? {});
  if (stops.every(x => x.state === 'done')) return { body, done: true };
  return { body: setupCard(stops, ui.dir?.people ?? {}, { kicker: 'Set up governance and staff', doneLead: 'Governance and staff are set up.', more: body, moreLabel: 'More details: everything recorded so far' }), done: false };
}

// ======================== Temple: governance ========================
export async function governanceTemplePage(h: HospitalityServices, session: string, name: string, [b, c]: (string | undefined)[], contact?: string, ui: Ui = {}): Promise<Routed> {
  const g = h.governance;
  const { place: _place, ...v } = await g.overview(session);
  const staff = ui.role ? await h.staffing.overview(session).catch(() => null) : null;
  // Links to Staff and budgets and to Money checks appear only for people whose jobs open those pages.
  const reach = { staffing: staff ? true : await h.staffing.overview(session).then(() => true, () => false), automation: await h.governanceAutomation.overview(session).then(() => true, () => false) };
  const board = boardBody(v, contact, ui, reach);
  let body = withSetup(board.body, setupInput(v, staff), ui).body, actions = board.actions;
  if (ui.dir) {   // person-first: set-up path (while open), the work cards, then the full board under More details
    const setup = withSetup('', setupInput(v, staff), ui);
    body = (setup.done ? '' : setup.body) + await governanceCards(g, session, v, ui) + govLinks(board.actions);
    actions = reach.staffing ? button(staffingUrl, 'Staff and budgets').replace(' data-opens-drawer', '') : '';
  }
  const main = drawer({ id: 'page-title', title: 'Governance', subtitle: name, close: '/temple', back: '/temple', backLabel: 'Overview', actions, body });
  if (!b) return { main };
  // One page per job (Committee and meetings, Court orders and directions, Cases and objections): the records and their buttons.
  const sub = (title: string, lead: string, parts: string, acts = '') => ({ main: drawer({ id: 'page-title', title, subtitle: name, close: governanceUrl, back: governanceUrl, backLabel: 'Governance', actions: acts, body: `<p class="gov-lead">${e(lead)}</p>` + parts }) });
  if (!c && b === 'committee') return sub('Committee and meetings', 'The governing body, its meetings and its resolutions.', board.parts.committee, (v.can.propose ? button(`${governanceUrl}/resolutions/new`, 'Propose a resolution', 'data-new-resolution') + button(`${governanceUrl}/meetings/new`, 'Schedule a meeting', 'data-new-meeting') : ''));
  if (!c && b === 'orders') return sub('Court orders and directions', 'Orders that bind the temple, and what the temple must do about each.', board.parts.orders);
  if (!c && b === 'objections') return sub('Cases and objections', 'Government cases about this temple, audit objections and inspection findings.', board.parts.objections, (v.can.auditRecord ? button(`${governanceUrl}/findings/new`, 'Record an audit objection', 'data-new-finding') : ''));
  if (b === 'resolutions' && c === 'new') return { main, drawer: panel('drawer-title', 'Propose a resolution', name, governanceUrl, form('/v1/governance/resolutions', 'governance-resolution-new', k('res') +
    select('kind', 'Kind', resolutionKindLabels) + input('title', 'Title', 'required minlength="5" maxlength="160"') + area('text', 'Resolution text', 'What the committee resolves') + dateField('meetingOn', 'Meeting date (optional)', '', false), 'Propose')) };
  if (b === 'meetings' && c === 'new') return { main, drawer: panel('drawer-title', 'Schedule a committee meeting', name, governanceUrl, form('/v1/governance/meetings', 'governance-meeting-new', k('mtg') +
    dateField('date', 'Date') + input('venue', 'Venue', 'required minlength="2" maxlength="120"') + area('agenda', 'Agenda (one item a line; "item|resolution number" links a resolution)', 'One item per line'), 'Schedule')) };
  if (b === 'meetings' && c) { const d = await optional(() => g.meeting(session, c)); return d ? { main, drawer: meetingDrawer(d, name, ui) } : null; }
  if (b === 'resolutions' && c) { const d = await optional(() => g.resolution(session, c)); return d ? { main, drawer: resolutionDrawer(d, name, ui) } : null; }
  if (b === 'findings' && c === 'new') return { main, drawer: panel('drawer-title', 'Record an audit objection', name, governanceUrl, form('/v1/governance/findings', 'governance-finding-new', k('fnd') +
    select('category', 'Category', findingCategoryLabels) + select('severity', 'Severity', severityLabels) + area('text', 'Objection', 'What was found') + input('amount', 'Amount involved (₹, optional)', 'inputmode="decimal"') +
    input('responseDays', 'Days allowed to answer (optional)', 'inputmode="numeric"') + select('linkKind', 'Rests on an existing record (optional)', [['', 'None'], ['sanitation-action', 'Sanitation corrective action'], ['maintenance-work-order', 'Maintenance work order']]) + input('linkNumber', 'Record number (when linked)', 'maxlength="64"'), 'Record objection')) };
  if (b === 'findings' && c) { const d = await optional(() => g.finding(session, c)); return d ? { main, drawer: findingDrawer(d, name, v.personId) } : null; }
  if (b === 'directions' && c) { const d = await optional(() => g.direction(session, c)); return d ? { main, drawer: directionDrawer(d, name) } : null; }
  if (b === 'cases' && c) { const d = await optional(() => g.caseDetail(session, c)); return d ? { main, drawer: caseDrawer(d, name, governanceUrl, ui) } : null; }
  if (b === 'orders' && c) { const d = await optional(() => g.courtOrder(session, c)); return d ? { main, drawer: courtOrderDrawer(d, name, governanceUrl) } : null; }
  return null;
}
// The page-per-job links on the Governance home, and the other actions that used to sit under "More details".
function govLinks(actions: string) {
  return `<section class="gov-cards" data-gov-links><header><h2>Records and other actions</h2><p>One page for each kind of record.</p></header><p class="gov-link-row">` +
    link(governanceUrl + '/committee', 'Committee and meetings', 'class="button btn-secondary" data-gov-page="committee"') + link(governanceUrl + '/orders', 'Court orders and directions', 'class="button btn-secondary" data-gov-page="orders"') +
    link(governanceUrl + '/objections', 'Cases and objections', 'class="button btn-secondary" data-gov-page="objections"') + `</p>${actions ? `<div class="gov-other-actions">${actions}</div>` : ''}</section>`;
}
type Board = Omit<Awaited<ReturnType<HospitalityServices['governance']['overview']>>, 'place'>;
function boardBody(v: Board, contact?: string, _ui: Ui = {}, reach = { staffing: true, automation: true }) {
  const handoff = `<div class="note" data-order-help><strong>Need to record a court order?</strong>
    <p>Temple staff can view orders here. Send the order copy, temple name, case number and any deadlines to the Ministry’s Department secretariat${contact ? ' · <strong data-order-contact>' + e(contact) + '</strong>' : ''}. Ask for the saved order number.</p>
    <p>Where they enter it · Ministry › Global administration › Choose a temple › Open temple › Record a court order</p>
    <p>${v.module === 'active' ? 'Check the order below, then open <a href="#directions-and-compliance">Directions and compliance</a> for any temple action.' : 'Governance must be active before the Ministry can save a new order. Ask the Ministry to check module activation for this temple.'}</p></div>`;
  const body = v.committee ? `<p data-governing-body>${e(caseNo(v.committee.number))} · term to ${e(v.committee.termTo)} · ${v.committee.members.length} members ${v.committee.live ? chip('In force', 'ok') : chip(v.committee.status, 'neutral')}</p>`
    : v.appointment ? `<p data-governing-body>Administrator appointed ${e(v.appointment.number)} until ${e(v.appointment.to)}</p>` : '<p data-governing-body class="empty">No committee or administrator is in force.</p>';
  const resolutions = table({ caption: 'Resolutions', head: ['Number', 'Title', 'Kind', 'Status'], attrs: 'data-governance-resolutions', rows: v.resolutions.map(r => [e(caseNo(r.number)),
    link(`${governanceUrl}/resolutions/${r.id}`, r.title, `data-resolution="${e(r.number)}"`), e(lbl(resolutionKindLabels, r.kind)), status(r.status)]), empty: 'No resolutions yet.' });
  const directions = table({ caption: 'Directions', head: ['Direction', 'Text', 'Due', 'Status'], attrs: 'data-governance-directions', rows: v.directions.map(d => [link(`${governanceUrl}/directions/${d.id}`, caseNo(d.number), `data-direction="${e(d.number)}"`),
    e(d.text), e(d.effectiveDue) + (d.paused ? ' ' + chip('paused by a stay', 'neutral') : ''), d.overdue ? chip('Overdue', 'danger') : status(d.status)]), empty: 'No directions to comply with.' });
  const orders = table({ caption: 'Court orders', head: ['Number', 'Court', 'Case', 'Status'], attrs: 'data-governance-orders', rows: v.orders.map(o => [link(`${governanceUrl}/orders/${o.id}`, caseNo(o.number), `data-court-order="${e(o.number)}" data-court-order-status="${e(o.number)}:${o.status}"`),
    e(o.court), e(o.courtCaseNumber), status(o.status)]), empty: 'No court orders recorded.' });
  const cases = table({ caption: 'Government cases', head: ['Number', 'Subject', 'Kind', 'Status'], attrs: 'data-governance-cases', rows: v.cases.map(x => [link(`${governanceUrl}/cases/${x.id}`, caseNo(x.number), `data-case="${e(x.number)}" data-case-status="${e(x.number)}:${x.status}"`),
    e(x.subject), e(lbl(caseKindLabels, x.kind)), status(x.status)]), empty: 'No cases about this temple.' });
  const findings = table({ caption: 'Findings', head: ['Number', 'Source', 'Severity', 'Due', 'Status'], attrs: 'data-governance-findings', rows: v.findings.map(f => [link(`${governanceUrl}/findings/${f.id}`, caseNo(f.number), `data-finding="${e(f.number)}"`),
    e(f.source), e(f.severity), e(f.dueOn), f.overdue ? chip('Overdue', 'danger') : status(f.status)]), empty: 'No findings.' });
  const meetings = table({ caption: 'Committee meetings', head: ['Number', 'Date', 'Status', 'Open follow-ups'], attrs: 'data-governance-meetings', rows: v.meetings.map(m => [link(`${governanceUrl}/meetings/${m.id}`, caseNo(m.number), `data-meeting="${e(m.number)}"`), e(m.date), status(m.status), String(m.followUps.filter(f => f.status === 'open').length)]), empty: 'No meetings yet.' });
  const buttons = (v.can.propose ? button(`${governanceUrl}/resolutions/new`, 'Propose a resolution', 'data-new-resolution', false) + button(`${governanceUrl}/meetings/new`, 'Schedule a meeting', 'data-new-meeting') : '') + (v.can.auditRecord ? button(`${governanceUrl}/findings/new`, 'Record an audit objection', 'data-new-finding') : '') +
    (reach.staffing ? button(staffingUrl, 'Staff and budgets', 'data-staffing-link').replace(' data-opens-drawer', '') : '') + (reach.automation ? button('/temple/governance-automation', 'Money checks and payroll sending', 'data-automation-link').replace(' data-opens-drawer', '') : '');
  const pending = v.pending.length && v.policy.source !== 'approved' ? `<p class="note" data-governance-policy>Some of the rules this page follows are still proposed values until the department decides them (${e(v.policy.source)}). This is a practice build.</p>` : '';
  const parts = { committee: `${pending}${section('Governing body', body)}${section('Committee meetings', meetings)}${section('Resolutions', resolutions)}`,
    orders: `${section('Directions and compliance', directions, { id: 'directions-and-compliance' })}${section('Court orders', handoff + orders, { id: 'court-orders' })}`,
    objections: `${section('Government cases', cases, { id: 'cases' })}${section('Audit objections and inspection findings', findings, { id: 'findings' })}` };
  return { actions: buttons, parts, body: parts.committee + parts.orders + parts.objections };
}
// ---------------------------------------------------------------- Committee and compliance work as cards (UI only)
// The board's open items, each as one card for the person who can act on it now; the details come from the same read calls the drawers use.
type G = HospitalityServices['governance'];
async function governanceCards(g: G, session: string, v: Board, ui: Ui) {
  const dir = ui.dir, people = dir?.people ?? {}, me = v.personId;
  const one = async <T>(f: () => Promise<T>) => { try { return await f(); } catch { return null; } };
  const [res, mtg, fnd, drc] = await Promise.all([
    Promise.all(v.resolutions.filter(r => r.status === 'voting' || r.status === 'passed').slice(0, 6).map(r => one(() => g.resolution(session, r.id)))),
    Promise.all(v.meetings.filter(m => m.status === 'scheduled' || (m.status === 'held' && !(m as { minutesSigned?: boolean }).minutesSigned)).slice(0, 4).map(m => one(() => g.meeting(session, m.id)))),
    Promise.all(v.findings.filter(f => f.status === 'open' || f.status === 'answered').slice(0, 6).map(f => one(() => g.finding(session, f.id)))),
    Promise.all(v.directions.filter(d => d.status === 'open').slice(0, 6).map(d => one(() => g.direction(session, d.id)))),
  ]);
  const cards: string[] = [], waiting: string[] = [];
  const members = v.committee?.members ?? [];
  const chair = members.find(m => m.seat === 'chair')?.personId;
  const memberLabel = (id: string) => { const m = members.find(x => x.personId === id); return nameOf(dir, id) + (m ? ` (${m.seat === 'chair' ? 'chairperson' : m.seat})` : ''); };
  const proposer = rolesWith('policy.propose', people, !!ui.eoFinal, ['executive-officer']).sort((a, b) => Number(b === 'appointed-administrator') - Number(a === 'appointed-administrator'))[0];
  for (const d of res) {
    if (!d) continue;
    const r = d.resolution, t = d.tally;
    const tallyText = t ? `${t.for} for, ${t.against} against, ${t.abstain} abstained · ${t.quorum} votes needed` : '';
    const voted = new Set(r.votes.map(x => x.personId));
    const notYet = members.filter(m => !voted.has(m.personId)).map(m => memberLabel(m.personId));
    if (d.can?.vote) cards.push(taskCard({ kind: 'vote', eyebrow: 'Your vote', title: r.title, text: e(r.text) + (tallyText ? `<br><small>${e(tallyText)}</small>` : ''),
      action: form('/v1/governance/resolutions/vote', 'governance-vote', hidden('resolution', r.id) + select('vote', 'Your vote', [['for', 'For'], ['against', 'Against'], ['abstain', 'Abstain'], ['recused', 'I have an interest (recuse)']]) +
        input('interest', 'Your interest (only if you recuse)', 'maxlength="300"'), 'Cast my vote'), after: 'When enough members have voted, the proposer closes voting and the chairperson signs.',
      help: needHelp(['committee-chair', 'executive-officer'], people, 'resolution') }));
    if (d.can?.close) cards.push(taskCard({ kind: 'close-voting', eyebrow: 'Voting open', title: r.title, text: e(tallyText) + (notYet.length ? `<br>Not voted yet: ${e(notYet.join(', '))}.` : '<br>Everyone has voted.'),
      people: peopleCards(dir, members.filter(m => !voted.has(m.personId)).slice(0, 2).map(m => ({ id: m.personId, heading: 'Still to vote' }))),
      action: form('/v1/governance/resolutions/close', 'governance-close', hidden('resolution', r.id), 'Close voting', true), after: 'Closing counts the votes. A passed resolution goes to the chairperson to sign.' }));
    else if (r.status === 'voting' && !d.can?.vote) waiting.push(taskCard({ kind: 'voting-wait', eyebrow: 'Voting open', title: r.title, tone: 'wait', text: e(tallyText) + (notYet.length ? `<br>Not voted yet: ${e(notYet.join(', '))}.` : ''),
      people: peopleCards(dir, [{ role: proposer, heading: 'Closes the voting' }]) }));
    if (d.can?.sign) cards.push(taskCard({ kind: 'sign-resolution', eyebrow: 'Your signature', title: r.title, text: `Passed: ${e(tallyText)}. Your signature puts it into effect.`,
      action: form('/v1/governance/resolutions/sign', 'governance-sign', hidden('resolution', r.id), 'Sign the resolution') }));
    else if (r.status === 'passed') waiting.push(taskCard({ kind: 'sign-wait', eyebrow: 'Passed, to be signed', title: r.title, tone: 'wait', text: 'The chairperson signs it to put it into effect.',
      people: peopleCards(dir, chair ? [{ id: chair, heading: 'Signs next' }] : [{ role: 'committee-chair', heading: 'Signs next' }]), help: needHelp(['committee-chair'], people, 'resolution') }));
  }
  for (const d of mtg) {
    if (!d) continue;
    const m = d.meeting, cm = d.committee?.members ?? [];
    const when = `${niceDate(m.date)}, ${m.venue}`;
    if (d.can.hold) cards.push(taskCard({ kind: 'hold-meeting', eyebrow: 'Meeting today', title: `Committee meeting, ${when}`, text: `Agenda: ${e(m.agenda.map(a => a.title).join('; '))}.`,
      action: form('/v1/governance/meetings/hold', 'governance-meeting-hold', hidden('meeting', m.id) + k('mth') + `<fieldset class="gp-actions"><legend>Who came</legend>${cm.map(x => `<label class="gp-check"><input type="checkbox" name="present[]" value="${e(x.personId)}"> ${e(memberLabel(x.personId))}</label>`).join('')}</fieldset>` +
        area('minutes', 'Minutes', 'What was discussed and decided', false), 'Record the meeting'), after: 'The chairperson then signs the minutes.' }));
    else if (m.status === 'scheduled') waiting.push(taskCard({ kind: 'meeting-next', eyebrow: 'Next meeting', title: when, tone: 'wait', text: `Agenda: ${e(m.agenda.map(a => a.title).join('; '))}.`,
      people: peopleCards(dir, chair ? [{ id: chair, heading: 'Chairperson' }] : []) }));
    if (d.can.sign && m.minutes.length) cards.push(taskCard({ kind: 'sign-minutes', eyebrow: 'Your signature', title: `Minutes of ${when}`, text: e(m.minutes[m.minutes.length - 1].text),
      action: form('/v1/governance/meetings/sign', 'governance-meeting-sign', hidden('meeting', m.id), 'Sign the minutes') }));
    if (d.can.followUp) cards.push(taskCard({ kind: 'followup-new', eyebrow: 'After the meeting', title: `Add a follow-up from ${niceDate(m.date)}`, text: 'Name who does it and by when.',
      action: form('/v1/governance/meetings/followups', 'governance-followup-new', hidden('meeting', m.id) + input('text', 'What needs doing', 'required minlength="5" maxlength="300"') +
        select('owner', 'Who does it', [['', 'Choose a member'], ...cm.map((x): [string, string] => [x.personId, memberLabel(x.personId)])]) + dateField('dueOn', 'By when'), 'Add follow-up') }));
  }
  for (const m of v.meetings) for (const f of m.followUps.filter(f => f.status === 'open' && (f as { ownerId?: string }).ownerId === me))
    cards.push(taskCard({ kind: 'followup-done', eyebrow: 'Your follow-up', title: f.text, text: `Due ${e(niceDate(f.dueOn))}.`,
      action: form('/v1/governance/meetings/followups/done', 'governance-followup-done', hidden('meeting', m.id) + hidden('followUp', f.id) + input('note', 'What you did', 'required minlength="3" maxlength="300"'), 'Mark done') }));
  for (const d of drc) {
    if (!d) continue;
    const x = d.direction;
    if (d.can?.report) cards.push(taskCard({ kind: 'direction', eyebrow: x.overdue ? 'Overdue direction' : 'Direction to follow', title: x.text, text: `Due ${e(niceDate(x.effectiveDue))}.`,
      action: form('/v1/governance/directions/report', 'governance-direction-report', hidden('direction', x.id) + area('text', 'What was done', 'What the temple did, with dates') + input('references', 'Letter or record numbers (optional)', 'maxlength="300"'), 'Report what was done'),
      after: 'The Ministry checks the report and closes the direction or sends it back.', tone: 'now' }));
  }
  for (const d of fnd) {
    if (!d) continue;
    const f = d.finding;
    if (d.can?.respond) cards.push(taskCard({ kind: 'finding', eyebrow: f.overdue ? 'Overdue objection' : 'Objection to answer', title: f.text, text: `${e(lbl(findingCategoryLabels, f.category))} · answer by ${e(niceDate(f.dueOn))}.`,
      people: peopleCards(dir, f.raisedBy ? [{ id: f.raisedBy, heading: 'Raised by' }] : []),
      action: form('/v1/governance/findings/respond', 'governance-finding-respond', hidden('finding', f.id) + area('text', 'What was done', 'What was done about it'), 'Send answer'),
      after: 'The auditor reads the answer and closes the objection or asks for more.' }));
    if (d.can?.close) cards.push(taskCard({ kind: 'finding-close', eyebrow: 'Answer to check', title: f.text, text: `Answer: ${e(f.responses.at(-1)?.text ?? '')}`,
      action: form('/v1/governance/findings/close', 'governance-finding-close', hidden('finding', f.id) + select('outcome', 'Your decision', [['close', 'Close it'], ['return', 'Ask for a better answer']]) + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Record') }));
    else if (f.status === 'answered') {
      const closers = (people['auditor'] ?? []).filter(p => p.login !== f.raisedBy);
      waiting.push(taskCard({ kind: 'finding-wait', eyebrow: 'Answer sent', title: f.text, tone: 'wait', text: `Answer: ${e(f.responses.at(-1)?.text ?? '')}<br>An auditor other than the one who raised it checks the answer and closes it.`,
        people: closers.length ? peopleCards(dir, closers.slice(0, 2).map(p => ({ id: p.login, role: 'auditor', heading: 'Checks next' }))) : '<p class="gov-text"><b>No second auditor yet.</b> Ask the Executive Officer to add one, or call the Ministry office.</p>',
        help: needHelp(['executive-officer', 'deputy-commissioner'], people, 'audit objection') }));
    }
  }
  if (v.can.propose && (v.committee?.live || v.appointment)) cards.push(taskCard({ kind: 'board-new', eyebrow: 'Committee business', title: 'Put something to the committee', text: 'Schedule a meeting, or propose a resolution for the members to vote on.',
    action: `<a class="button path-action" data-opens-drawer href="${governanceUrl}/meetings/new">Schedule a meeting →</a> <a class="button btn-secondary" data-opens-drawer href="${governanceUrl}/resolutions/new">Propose a resolution</a>` }));
  if (v.can.auditRecord) cards.push(taskCard({ kind: 'finding-new', eyebrow: 'Audit', title: 'Record an audit objection', text: 'Write what you found; the temple answers it here.',
    action: `<a class="button path-action" data-opens-drawer href="${governanceUrl}/findings/new">Record an objection →</a>` }));
  const committee = members.length ? `<section class="gov-cards" data-gov-committee><header><h2>Your committee</h2><p>${e(caseNo(v.committee!.number))} · until ${e(niceDate(v.committee!.termTo))}</p></header>${peopleCards(dir, members.map(m => ({ id: m.personId, heading: m.seat === 'chair' ? 'Chairperson' : m.seat === 'trustee' ? 'Trustee' : 'Member' })))}</section>` : '';
  return cardList('Your work today', 'One card for each thing you can do now. Everything else is on its own page below.', cards, 'Nothing needs you right now.') +
    cardList('Waiting on others', 'Open items, with the person who has them now.', waiting) + committee;
}
const resolutionDrawer = (d: Awaited<ReturnType<HospitalityServices['governance']['resolution']>>, name: string, ui: Ui = {}) => {
  const r = d.resolution;
  const votes = d.can?.vote ? section('Your vote', form('/v1/governance/resolutions/vote', 'governance-vote', hidden('resolution', r.id) + select('vote', 'Vote', [['for', 'For'], ['against', 'Against'], ['abstain', 'Abstain'], ['recused', 'Recuse (I have an interest)']]) +
    input('interest', 'Interest declared (needed to recuse)', 'maxlength="300"'), 'Cast vote')) : '';
  const close = d.can?.close ? form('/v1/governance/resolutions/close', 'governance-close', hidden('resolution', r.id), 'Close voting', true) : '';
  const sign = d.can?.sign ? section('Sign', form('/v1/governance/resolutions/sign', 'governance-sign', hidden('resolution', r.id), 'Sign the resolution')) : '';
  const tally = r.tally ? `<p data-tally>For ${r.tally.for} · against ${r.tally.against} · abstain ${r.tally.abstain} · recused ${r.tally.recused} · quorum ${r.tally.quorum} ${r.tally.quorate ? chip('Quorate', 'ok') : chip('No quorum', 'danger')}</p>` : '';
  return panel('drawer-title', caseNo(r.number), name, governanceUrl, `${kvs([['Title', e(r.title)], ['Kind', e(lbl(resolutionKindLabels, r.kind))], ['Status', status(r.status)], ['Meeting', e(r.meetingOn)], ['Text', e(r.text)]])}${tally}${votes}${close}${sign}${history(r.history, ui)}`);
};
const meetingDrawer = (d: Awaited<ReturnType<HospitalityServices['governance']['meeting']>>, name: string, ui: Ui = {}) => {
  const m = d.meeting;
  const hold = d.can.hold ? section('Record the meeting', form('/v1/governance/meetings/hold', 'governance-meeting-hold', hidden('meeting', m.id) + k('mth') + `<fieldset><legend>Present</legend>${(d.committee?.members ?? []).map(x => `<label><input type="checkbox" name="present[]" value="${e(x.personId)}"> ${e(nameOf(ui.dir, x.personId))} (${e(x.seat)})</label>`).join('')}</fieldset>` +
    area('minutes', 'Minutes', 'What was discussed and resolved', false), 'Record meeting')) : '';
  const revise = d.can.revise ? section('Revise minutes', form('/v1/governance/meetings/minutes', 'governance-meeting-minutes', hidden('meeting', m.id) + area('minutes', 'New version of the minutes', ''), 'Save new version')) : '';
  const sign = d.can.sign && m.minutes.length ? section('Sign the minutes', form('/v1/governance/meetings/sign', 'governance-meeting-sign', hidden('meeting', m.id), 'Sign version ' + m.minutes.length)) : '';
  const add = d.can.followUp ? section('Add a follow-up', form('/v1/governance/meetings/followups', 'governance-followup-new', hidden('meeting', m.id) + input('text', 'Action', 'required minlength="5" maxlength="300"') + select('owner', 'Responsible committee member', [['', 'Choose a member'], ...(d.committee?.members ?? []).map((x): [string,string] => [x.personId, nameOf(ui.dir, x.personId) + ' · ' + x.seat])]) + dateField('dueOn', 'Due'), 'Add')) : '';
  const followUps = table({ caption: 'Follow-up actions', head: ['Action', 'Owner', 'Due', 'Status'], attrs: 'data-meeting-followups', rows: m.followUps.map(f => [e(f.text), e(nameOf(ui.dir, f.ownerId)), e(f.dueOn), f.status === 'done' ? status('done') : f.overdue ? status('overdue') : status('open')]), empty: 'No follow-up actions.' });
  const done = m.followUps.filter(f => f.status === 'open').map(f => form('/v1/governance/meetings/followups/done', 'governance-followup-done', hidden('meeting', m.id) + hidden('followUp', f.id) + input('note', 'Done: ' + f.text, 'required minlength="3" maxlength="300"'), 'Mark done')).join('');
  const quorum = m.quorum ? `<p data-quorum>${m.quorum.present} of ${m.quorum.members} present · quorum ${m.quorum.required} ${m.quorum.quorate ? chip('Quorate', 'ok') : chip('No quorum', 'danger')}</p>` : '';
  const minutes = m.minutes.length ? section('Minutes', `<p data-minutes-version="${m.minutes.length}">Version ${m.minutes.length}${m.minutesSigned ? ' ' + chip('Signed', 'ok') : ' (unsigned)'}</p><p>${e(m.minutes[m.minutes.length - 1].text)}</p>`) : '';
  return panel('drawer-title', caseNo(m.number), name, governanceUrl, `${kvs([['Date', e(m.date)], ['Venue', e(m.venue)], ['Status', status(m.status)], ['Agenda', m.agenda.map(a => e(a.title) + (a.resolutionNumber ? ' (' + e(a.resolutionNumber) + ')' : '')).join('<br>')]])}${quorum}${hold}${minutes}${revise}${sign}${followUps}${done}${add}${history(m.history, ui)}`);
};
const findingDrawer = (d: Awaited<ReturnType<HospitalityServices['governance']['finding']>>, name: string, _me: string) => {
  const f = d.finding;
  const respond = d.can?.respond ? section('Answer', form('/v1/governance/findings/respond', 'governance-finding-respond', hidden('finding', f.id) + area('text', 'Action taken', 'What was done about the finding'), 'Send answer')) : '';
  const close = d.can?.close ? section('Close or return', form('/v1/governance/findings/close', 'governance-finding-close', hidden('finding', f.id) + select('outcome', 'Outcome', [['close', 'Close'], ['return', 'Return for a better answer']]) + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Record')) : '';
  const answers = f.responses.length ? table({ caption: 'Answers', head: ['When', 'By', 'Answer'], rows: f.responses.map(x => [e(ist(x.at)), e(x.by), e(x.text)]), empty: '' }) : '';
  return panel('drawer-title', caseNo(f.number), name, governanceUrl, `${kvs([['Source', e(f.source)], ['Category', e(lbl(findingCategoryLabels, f.category))], ['Severity', e(f.severity)], ['Due', e(f.dueOn)], ['Status', status(f.status)], ['Finding', e(f.text)],
    ...(f.amountMinor ? [['Amount involved', rupees(f.amountMinor)] as [string, string]] : [])])}${answers}${respond}${close}${history(f.history)}`);
};
const directionDrawer = (d: Awaited<ReturnType<HospitalityServices['governance']['direction']>>, name: string, close = governanceUrl) => {
  const x = d.direction;
  const report = d.can?.report ? section('Report compliance', form('/v1/governance/directions/report', 'governance-direction-report', hidden('direction', x.id) + area('text', 'What was done', 'Compliance evidence') + input('references', 'References (optional)', 'maxlength="300"'), 'Report')) : '';
  const verify = d.can?.verify ? section('Verify', form('/v1/governance/directions/verify', 'governance-direction-verify', hidden('direction', x.id) + select('outcome', 'Outcome', [['accepted', 'Accept'], ['returned', 'Return']]) + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Record verification')) : '';
  const reports = x.reports.length ? table({ caption: 'Reports', head: ['When', 'By', 'Report'], rows: x.reports.map(r => [e(ist(r.at)), e(r.by), e(r.text)]), empty: '' }) : '';
  return panel('drawer-title', caseNo(x.number), name, close, `${kvs([['Direction', e(x.text)], ['Due', e(x.effectiveDue)], ['Status', status(x.status)], ['Owner', e(x.owner)]])}${reports}${report}${verify}${history(x.history)}`);
};
type CaseDetail = Awaited<ReturnType<HospitalityServices['governance']['caseDetail']>>;
// The forms on a case, one per officer action; the same fields and endpoints as before, with people picked by name and phone.
// Reviewers listed with the usual first reviewer on top (presentation only; every listed officer can still be chosen).
const reviewOrder = (role: string) => { const i = ['jurisdiction-reviewer', 'assistant-commissioner', 'deputy-commissioner', 'sanctioner', 'hrice-commissioner'].indexOf(role); return i < 0 ? 99 : i; };
const ROUTE_NOTE = 'Please review the file and recommend.';
export function caseForms(d: CaseDetail, ui: Ui = {}) {
  const c = d.case, dir = ui.dir;
  const reviewerLabel = (r: { personId: string; role: string }) => { const p = dir?.byId.get(r.personId); return p ? [p.name, roleName(r.role), p.phone ? phoneShort(p.phone) : ''].filter(Boolean).join(' · ') : `${r.personId} (${r.role})`; };
  const route = d.can.route ? form('/v1/governance/cases/route', 'governance-case-route', hidden('case', c.id) + select('reviewer', dir ? 'Send to this reviewer' : 'Reviewer', (dir ? [...d.reviewers].sort((a, b) => reviewOrder(a.role) - reviewOrder(b.role)) : d.reviewers).map(r => [r.personId, reviewerLabel(r)] as [string, string])) +
    input('note', 'Note for the reviewer (optional)', `maxlength="500"${dir ? ` value="${e(ROUTE_NOTE)}"` : ''}`), dir ? 'Send to the reviewer' : 'Route') : '';
  const review = d.can.review ? form('/v1/governance/cases/review', 'governance-case-review', hidden('case', c.id) + (dir ? `<label>What the file shows <small class="gp-hint">A few sentences, at least 10 letters. The deciding officer reads this.</small><textarea name="findings" rows="3" required minlength="10" maxlength="2000" placeholder="For example: the temple is registered and active; no committee is in force."></textarea></label>` : area('findings', 'Findings', 'What the file shows')) +
    select('recommendation', dir ? 'What you recommend' : 'Recommendation', outcomeLabels), dir ? 'Send my review' : 'Record review') : '';
  const advise = d.can.advise ? form('/v1/governance/cases/advise', 'governance-case-advise', hidden('case', c.id) + select('vote', dir ? 'Your advice' : 'Advice', [['for', 'For'], ['against', 'Against'], ['abstain', 'Abstain']]) + input('note', 'Note (optional)', 'maxlength="500"'), 'Give advice') : '';
  const candidates = d.candidates && 'voters' in d.candidates ? [...new Map([...(d.candidates.voters ?? []), ...(d.candidates.signers ?? [])].map(x => [x.personId, x])).values()] : [];
  const memberOptions = candidates.map(x => { const p = dir?.byId.get(x.personId); return [x.personId, p ? [p.name, roleName(x.role), p.phone ? phoneShort(p.phone) : ''].filter(Boolean).join(' · ') : x.personId] as [string, string]; });
  const committee = d.candidates && 'voters' in d.candidates && c.kind === 'committee-constitution'
    ? (dir && memberOptions.length ? area('members', 'Choose the chairperson, members and trustees', 'One person and seat per row').replace('<textarea ', `<textarea data-options="${e(JSON.stringify(memberOptions))}" `)
      : area('members', 'Members (one per line: person|chair, person|member, person|trustee)', 'Enter one person and seat per line')) + input('termMonths', dir ? 'Term of the committee (months)' : 'Term (months)', `inputmode="numeric" required${dir ? ' value="36"' : ''}`) : '';
  const admins = d.candidates && 'administrators' in d.candidates ? d.candidates.administrators ?? [] : [];
  const adminField = dir && c.kind !== 'administrator-appointment' ? '' : dir && admins.length ? personPicker('person', 'Administrator to appoint (for an appointment)', admins.map(x => { const p = dir.byId.get(x.personId); return [x.personId, p ? p.name + (p.phone ? ' · ' + phoneShort(p.phone) : '') : x.personId] as [string, string]; }), '', { required: false, empty: 'Nobody (not an appointment)' })
    : input('person', 'Administrator (person id, for an appointment)', '');
  const decide = d.can.decide ? form('/v1/governance/cases/decide', 'governance-case-decide', hidden('case', c.id) + k('dec') + select('outcome', dir ? 'Your decision' : 'Outcome', outcomeLabels) + area('orderText', dir ? 'Order text (what the order says)' : 'Order text', 'The order issued') +
    area('directions', 'Directions (one per line: text | days | temple or ministry)', '', false) + input('departureReason', 'Reason for departing from the advice (if any)', 'maxlength="1000"') + committee + adminField, 'Issue the order') : '';
  const withdraw = d.can.withdraw ? form('/v1/governance/cases/withdraw', 'governance-case-withdraw', hidden('case', c.id) + input('reason', 'Reason', 'required minlength="5" maxlength="500"'), 'Withdraw the case', true) : '';
  return { route, review, advise, decide, withdraw };
}
const phoneShort = (p: string) => p.replace(/^(\+91)?(\d{5})(\d{5})$/, '$2 $3');
export function caseDrawer(d: CaseDetail, name: string, close: string, ui: Ui = {}) {
  const c = d.case;
  const f = caseForms(d, ui);
  const route = f.route ? section('Route to a reviewer', f.route) : '';
  const review = f.review ? section('Review', f.review) : '';
  const advise = f.advise ? section('Parishat advice', f.advise) : '';
  const decide = f.decide ? section('Decide', f.decide) : '';
  const withdraw = f.withdraw;
  const dirs = d.directions.length ? table({ caption: 'Directions', head: ['Direction', 'Text', 'Due', 'Status'], rows: d.directions.map(x => [e(caseNo(x.number)), e(x.text), e(x.effectiveDue), status(x.status)]), empty: '' }) : '';
  const notes = d.notes && c.review ? kvs([['Review', e(c.review.findings)], ['Recommendation', e(c.review.recommendation)]]) : '';
  return panel('drawer-title', caseNo(c.number), name, close, `${kvs([['Subject', e(c.subject)], ['Kind', e(lbl(caseKindLabels, c.kind))], ['Status', status(c.status)], ['Summary', e(c.summary)], ...(c.decision ? [['Order', e(caseNo(c.decision.orderNumber) + ': ' + c.decision.orderText)] as [string, string]] : [])])}${notes}${dirs}${route}${review}${advise}${decide}${withdraw}${history(c.history, ui)}`);
}
type OrderDetail = Awaited<ReturnType<HospitalityServices['governance']['courtOrder']>>;
export function courtOrderDrawer(d: OrderDetail, name: string, close: string) {
  const o = d.order;
  const change = d.can?.change ? section('Record a later order', form('/v1/governance/court-orders/change', 'governance-order-change', hidden('order', o.id) + k('chg') + select('to', 'Effect', [['stayed', 'Stayed'], ['in-force', 'Stay lifted'], ['modified', 'Modified'], ['vacated', 'Vacated'], ['disposed', 'Disposed']]) +
    input('laterOrderRef', 'Later order reference', 'required minlength="3"') + input('laterOrderDate', 'Later order date (YYYY-MM-DD)', 'required pattern="\\d{4}-\\d{2}-\\d{2}"') + area('note', 'Note', 'What the later order says') + area('directions', 'New directions (text | days | owner)', '', false), 'Record')) : '';
  const dirs = d.directions.length ? table({ caption: 'Directions', head: ['Direction', 'Text', 'Due', 'Status'], rows: d.directions.map(x => [e(caseNo(x.number)), e(x.text), e(x.effectiveDue), status(x.status)]), empty: '' }) : '';
  const hearings = (o.hearings ?? []).length ? table({ caption: 'Hearings', head: ['Date', 'Purpose', 'Outcome'], attrs: 'data-order-hearings', rows: (o.hearings ?? []).map(x => [e(x.date), e(x.purpose), e(x.outcome ?? 'Awaited')]), empty: '' }) : '';
  const hearingForm = d.can?.change ? section('Hearing', form('/v1/governance/court-orders/hearing', 'governance-order-hearing', hidden('order', o.id) + input('date', 'Hearing date (YYYY-MM-DD)', 'required pattern="\\d{4}-\\d{2}-\\d{2}"') + input('purpose', 'Purpose', 'required minlength="3"') + input('outcome', 'Outcome (after the hearing)', 'maxlength="500"').replace(' required', ''), 'Record hearing', true)) : '';
  const changes = o.changes.length ? table({ caption: 'Later orders', head: ['Reference', 'Effect', 'Date'], rows: o.changes.map(x => [e(x.laterOrderRef), status(x.to), e(x.laterOrderDate)]), empty: '' }) : '';
  return panel('drawer-title', caseNo(o.number), name, close, `<span data-court-order-status="${e(o.number)}:${o.status}"></span>${kvs([['Court', e(o.court)], ['Case', e(o.courtCaseNumber)], ['Kind', e(lbl(courtKindLabels, o.kind))], ['Order date', e(o.orderDate)], ['Status', status(o.status)], ['Summary', e(o.summary)]])}${changes}${hearings}${dirs}${change}${hearingForm}${history(o.history)}`);
}

// ======================== Temple: staffing ========================
export async function staffingTemplePage(h: HospitalityServices, session: string, name: string, [b, c]: (string | undefined)[], ui: Ui = {}): Promise<Routed> {
  const { place: _place, ...v } = await h.staffing.overview(session);
  const gov = ui.role ? await h.governance.overview(session).catch(() => null) : null;
  const sb = staffBody(v, ui);
  const labour = await h.staffing.labourView(session).catch(() => null);
  // Staff & Budgets (UR-4, Shashi 2026-12-18): one simple page. The contract-labour budget on top (approved, committed, left), then
  // four tabs: contract workers, temple staff, pay and attendance, history. Your work today (cards) sits above the tabs.
  const setup = gov ? withSetup('', setupInput(gov, v), ui) : { body: '', done: true };
  const cards = staffCards(v, ui, setup.done ? [] : ['budget-new']);
  const contractBody = section('Contract workers', labour ? labourWorkers(labour) : '<p class="empty">Contract workers are shown to the staff administrator, the accountant and the Executive Officer.</p>', { id: 'contract-labour' });
  const teamBody = `<p class="sb-note">People and their roles are kept in <a href="/temple/users">Users &amp; Roles</a>, so there is one list of people. Units, positions, registered workers and acting arrangements are here.</p>` +
    section('Organization', sb.parts.org) + section('Workforce', sb.parts.workers) + section('Delegations (acting arrangements)', sb.parts.dels);
  const payBody = section('Shifts and attendance', sb.parts.shifts) + sb.parts.payroll + sb.parts.budgets;
  const historyBody = section('History', labour ? labourHistory(labour) : '<p class="empty">Nothing yet.</p>', { id: 'staff-history' });
  const jobLinks = `<section class="gov-cards" data-sb-links><header><h2>Records</h2><p>One page for each job.</p></header><p class="gov-link-row">` +
    link(staffingUrl + '/contract', 'Contract workers', 'class="button btn-secondary" data-sb-page="contract"') + link(staffingUrl + '/team', 'Temple staff', 'class="button btn-secondary" data-sb-page="team"') +
    link(staffingUrl + '/pay', 'Pay and attendance', 'class="button btn-secondary" data-sb-page="pay"') + link(staffingUrl + '/history', 'History', 'class="button btn-secondary" data-sb-page="history"') + '</p></section>';
  const body = (labour ? budgetCard(labour) : '') + (setup.done ? '' : setup.body) + (cards ? `<div class="sb-today">${cards}</div>` : '') + jobLinks;
  const actions = [labour?.can.engage && labour.current ? `<a class="button" data-opens-drawer href="${staffingUrl}/labour/engage" data-labour-engage>+ Engage a contract worker</a>` : '',
    labour?.can.propose && !labour.budgets.some(x => x.status === 'proposed') ? button(`${staffingUrl}/labour/budget-new`, labour.current ? 'Propose a budget' : 'Propose the contract-labour budget', 'data-labour-propose') : '',
    `<details class="sb-more-actions"><summary>More actions</summary>${sb.actions}</details>`].filter(Boolean).join(' ');
  const main = drawer({ id: 'page-title', title: 'Staff and budgets', subtitle: name, close: '/temple', back: '/temple', backLabel: 'Overview', actions: sb.actions ? actions : actions.replace(/<details class="sb-more-actions">[^]*<\/details>/, ''), body });
  if (!b) return { main };
  // One page per job: contract workers, temple staff, pay and attendance, history.
  const subPage = (title: string, lead: string, inner: string, acts = '') => ({ main: drawer({ id: 'page-title', title, subtitle: name, close: staffingUrl, back: staffingUrl, backLabel: 'Staff and budgets', actions: acts, body: `<p class="gov-lead">${e(lead)}</p>` + inner }) });
  if (!c && b === 'contract') return subPage('Contract workers', 'People engaged by the day through a firm, within the approved budget.', contractBody + (labour ? budgetCard(labour) : ''),
    [labour?.can.engage && labour.current ? `<a class="button" data-opens-drawer href="${staffingUrl}/labour/engage" data-labour-engage>+ Engage a contract worker</a>` : '', labour?.can.propose && !labour.budgets.some(x => x.status === 'proposed') ? button(`${staffingUrl}/labour/budget-new`, labour.current ? 'Propose a budget' : 'Propose the contract-labour budget', 'data-labour-propose') : ''].filter(Boolean).join(' '));
  if (!c && b === 'team') return subPage('Temple staff', 'Units and positions, registered workers and acting arrangements.', teamBody,
    (v.can.org ? button(`${staffingUrl}/org/new`, 'Add unit or position', 'data-new-org') + button(`${staffingUrl}/workers/new`, 'Register a worker', 'data-new-worker') + button(`${staffingUrl}/delegations/new`, 'Propose a delegation', 'data-new-delegation') : ''));
  if (!c && b === 'pay') return subPage('Pay and attendance', 'Shifts, attendance, payroll and the staff budgets.', payBody,
    (v.can.roster ? button(`${staffingUrl}/shifts/new`, 'Create a shift', 'data-new-shift') : '') + (v.can.payrollPropose ? button(`${staffingUrl}/payroll/new`, 'Propose payroll export', 'data-new-payroll') : '') + (v.can.budgetPropose ? button(`${staffingUrl}/budgets/new`, 'Propose a budget', 'data-new-budget') : ''));
  if (!c && b === 'history') return subPage('History', 'What happened to contract workers and budgets over time.', historyBody);
  const close = staffingUrl;
  if (b === 'labour' && labour) { const d = labourDrawer(labour, c, name, ui); return d ? { main, drawer: d } : null; }
  if (b === 'org' && c === 'new') return { main, drawer: panel('drawer-title', 'Add a unit or position', name, close,
    form('/v1/staffing/org/units', 'staffing-unit-new', k('unit') + input('code', 'Code', 'required maxlength="32"') + input('name', 'Unit name', 'required maxlength="80"') + select('parent', 'Parent unit (optional)', [['', 'None'], ...v.org.filter(o => o.kind === 'unit').map(o => [o.id, o.name] as [string, string])]).replace(' required', ''), 'Add unit') +
    section('Position', form('/v1/staffing/org/positions', 'staffing-position-new', k('pos') + input('code', 'Code', 'required maxlength="32"') + input('name', 'Title', 'required maxlength="80"') + select('parent', 'Unit', v.org.filter(o => o.kind === 'unit').map(o => [o.id, o.name] as [string, string])) +
      select('reportsTo', 'Reports to', [['', 'Nobody'], ...v.org.filter(o => o.kind === 'position').map(o => [o.id, o.name] as [string, string])]).replace(' required', ''), 'Add position'))) };
  if (b === 'org' && c) { const o = v.org.find(x => x.id === c); return o ? { main, drawer: panel('drawer-title', `${o.code} ${o.name}`, name, close, kvs([['Kind', e(o.kind)], ['Status', status(o.status)], ['Holder', o.holder ? personInline(ui.dir, o.holder.personId) : 'Vacant']]) +
    (o.kind === 'position' && v.can.org ? section('Holder', form('/v1/staffing/org/hold', 'staffing-hold', hidden('position', o.id) + personPicker('person', 'Person (leave empty to vacate)', personOptions(ui.dir), input('person', 'Person id (empty to vacate)', 'maxlength="64"'), { required: false, empty: 'Nobody (vacate)' }), 'Set holder')) : '')) } : null; }
  if (b === 'delegations' && c === 'new') return { main, drawer: panel('drawer-title', 'Propose a delegation', name, close, form('/v1/staffing/delegations', 'staffing-delegation-new', k('del') + personPicker('delegate', 'Who will act', personOptions(ui.dir, undefined, [v.personId]), input('delegate', 'Delegate (person id)', 'required')) +
    delegableActions(ui) + dateField('from', 'From', v.today) + dateField('to', 'To') +
    select('instrumentKind', 'Instrument', [['order', 'Temple order'], ['letter', 'Letter'], ['court-order', 'Court order'], ['government-order', 'Government order']]) + input('instrumentReference', 'Instrument reference', 'required') +
    dateField('instrumentDate', 'Date of the order or letter', v.today) + input('courtOrder', 'Court order id (court appointments)', '') + input('reason', 'Reason', 'required minlength="10" maxlength="500"'), 'Propose')) };
  if (b === 'delegations' && c) { const x = v.delegations.find(d => d.id === c); return x ? { main, drawer: panel('drawer-title', caseNo(x.number), name, close, kvs([['Delegate', personInline(ui.dir, x.delegate.personId)], ['Actions', e(x.actions.map(permissionWords).join(', '))], ['Period', `${e(x.from)} to ${e(x.to)}`], ['Instrument', e(`${x.instrument.kind} ${x.instrument.reference}`)], ['Status', status(x.status)], ['Reason', e(x.reason)]]) +
    (x.status === 'proposed' && v.can.delegationApprove ? section('Decide', form('/v1/staffing/delegations/decide', 'staffing-delegation-decide', hidden('delegation', x.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Record decision')) : '') +
    (x.status === 'active' && !x.granted && x.delegator?.personId === v.personId ? section('Activate', '<p>Creates the acting assignment for the delegate under your own authority, for the days that remain.</p>' + form('/v1/staffing/delegations/activate', 'staffing-delegation-activate', hidden('delegation', x.id), 'Activate the acting assignment')) : '') +
    (x.granted ? `<p data-delegation-granted>${chip('Acting assignment in force', 'ok')}</p>` : '') +
    (x.status === 'active' || x.status === 'proposed' ? section('Revoke', form('/v1/staffing/delegations/revoke', 'staffing-delegation-revoke', hidden('delegation', x.id) + input('reason', 'Reason', 'required minlength="5" maxlength="500"'), 'Revoke', true)) : '') + history(x.history, ui)) } : null; }
  if (b === 'workers' && c === 'new') return { main, drawer: panel('drawer-title', 'Register a worker', name, close, form('/v1/staffing/workers', 'staffing-worker-new', k('wrk') + input('code', 'Code', 'required maxlength="32"') + input('name', 'Name', 'required maxlength="80"') +
    select('category', 'Category', workerCategoryLabels) + personPicker('person', 'Person (not needed for volunteers)', personOptions(ui.dir), input('person', 'Person id (all but volunteers)', ''), { required: false, empty: 'Volunteer (no login)' }) + select('position', 'Position (optional)', [['', 'None'], ...v.org.filter(o => o.kind === 'position').map(o => [o.id, o.name] as [string, string])]).replace(' required', ''), 'Register')) };
  if (b === 'workers' && c) { const w = v.workers.find(x => x.id === c); return w ? { main, drawer: panel('drawer-title', `${w.code} ${w.name}`, name, close, kvs([['Category', e(lbl(workerCategoryLabels, w.category))], ['Status', status(w.status)], ['Based on', e(`${w.basis.kind} ${w.basis.reference}`)],
    ['Induction', w.induction ? e(`${w.induction.completedOn} (valid to ${w.induction.validUntil})`) : 'None']]) +
    (w.category === 'volunteer' && v.can.roster ? section('Record induction', form('/v1/staffing/workers/induct', 'staffing-induct', hidden('worker', w.id) + input('topics', 'Topics covered', 'required minlength="5"') + dateField('completedOn', 'Done on', v.today, false), 'Record induction')) : '') +
    (v.can.org ? form('/v1/staffing/workers/status', 'staffing-worker-status', hidden('worker', w.id) + hidden('status', w.status === 'active' ? 'inactive' : 'active'), w.status === 'active' ? 'Take off the roster' : 'Return to the roster', true) : '') + history(w.history, ui)) } : null; }
  if (b === 'shifts' && c === 'new') return { main, drawer: panel('drawer-title', 'Create a shift', name, close, form('/v1/staffing/shifts', 'staffing-shift-new', k('shf') + dateField('date', 'Day', v.today) + timeField('start', 'Starts', '06:00') +
    timeField('end', 'Ends', '14:00') + input('post', 'Post', 'required maxlength="80"') + input('capacity', 'Places', 'required inputmode="numeric" value="1"') + `<label><input type="checkbox" name="needsInduction" value="true"> Volunteers need a valid induction</label>`, 'Create shift')) };
  if (b === 'shifts' && c) { const s = v.shifts.find(x => x.id === c); return s ? { main, drawer: shiftDrawer(s, v, name) } : null; }
  if (b === 'payroll' && c === 'new') return { main, drawer: panel('drawer-title', 'Propose a payroll export', name, close, form('/v1/staffing/payroll', 'staffing-payroll-new', k('pay') + dateField('from', 'From', lastMonth(v.today)[0]) + dateField('to', 'To', lastMonth(v.today)[1]), 'Prepare payroll')) };
  if (b === 'payroll' && c) { const p = v.payroll.find(x => x.id === c); return p ? { main, drawer: panel('drawer-title', caseNo(p.number), name, close, kvs([['Period', `${e(p.periodFrom)} to ${e(p.periodTo)}`], ['Status', status(p.status)], ['Format', 'Synthetic demonstration (no live payroll)'],
    ['Totals', `${p.totals.workers} workers · ${p.totals.shifts} shifts · ${p.totals.minutes} minutes`]]) + table({ caption: 'Rows', head: ['Code', 'Category', 'Shifts', 'Present', 'Late', 'Absent', 'Minutes'], rows: p.rows.map(r => [e(r.code), e(r.category), String(r.shifts), String(r.present), String(r.late), String(r.absent), String(r.minutes)]), empty: '' }) +
    (p.status === 'proposed' && v.can.payrollApprove ? section('Decide', form('/v1/staffing/payroll/decide', 'staffing-payroll-decide', hidden('payroll', p.id) + select('decision', 'Decision', [['approve', 'Approve and issue'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5"'), 'Record decision')) : '') +
    (p.status === 'issued' && v.can.payrollPropose ? `<p><a class="button" data-payroll-download href="/v1/staffing/payroll/file?id=${e(p.id)}">Download export</a></p>` : '')) } : null; }
  if (b === 'budgets' && c === 'new') return { main, drawer: panel('drawer-title', 'Propose a budget or revision', name, close, form('/v1/staffing/budgets', 'staffing-budget-new', k('bud') + input('period', 'Period label (e.g. FY2026-27)', 'required maxlength="20"') + dateField('from', 'From') +
    dateField('to', 'To') + area('lines', 'Lines (one per line: code | head | amount in ₹)', 'SAL | Salaries | 120000') + input('reason', 'Reason', 'required minlength="5"'), 'Propose')) };
  if (b === 'budgets' && c) { const bd = await optional(() => h.staffing.budgetView(session, c)); if (!bd) return null; const x = bd.budget;
    return { main, drawer: panel('drawer-title', `${x.number} (revision ${x.revision})`, name, close, kvs([['Period', `${e(x.period)}: ${e(x.periodFrom)} to ${e(x.periodTo)}`], ['Status', status(x.status)], ['Total', rupees(x.totalMinor)], ['Committee resolution', x.needsCommittee ? 'Needed (provisional threshold)' : 'Not needed']]) +
      table({ caption: 'Lines', head: ['Code', 'Head', 'Budget', 'Actual', 'Remaining'], rows: bd.lines.map(l => [e(l.code), e(l.head), rupees(l.amountMinor), rupees(l.actualMinor), rupees(l.remainingMinor)]), empty: '' }) +
      (x.status === 'proposed' && v.can.budgetApprove ? section('Decide', form('/v1/staffing/budgets/decide', 'staffing-budget-decide', hidden('budget', x.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('resolution', 'Committee resolution id (when needed)', '') + input('note', 'Note', 'required minlength="5"'), 'Record decision')) : '') +
      (x.status === 'approved' && v.can.actuals ? section('Record actual spending', form('/v1/staffing/budgets/actuals', 'staffing-budget-actual', hidden('budget', x.id) + select('line', 'Line', x.lines.map(l => [l.code, l.head] as [string, string])) + select('source', 'Source', [['accounting', 'Accounting entry'], ['procurement', 'Procurement request']]) +
        input('reference', 'Record reference', 'required') + input('amount', 'Amount (₹)', 'required inputmode="decimal"'), 'Record')) : '') + history(x.history)) }; }
  return null;
}
// ---- Contract labour (rule CL-1): budget, daily rates per trade, engagements by the day; the budget can never be passed. ----
type LabourView = Awaited<ReturnType<HospitalityServices['staffing']['labourView']>>;
// The contract-labour budget at a glance: approved, committed, left, and a bar. Refused engagements never pass it (CL-1).
function budgetCard(v: LabourView) {
  const b = v.current, pending = v.budgets.find(x => x.status === 'proposed');
  const waiting = pending ? `<p class="sb-pending">${pending && v.can.approve && pending.proposedBy !== v.personId
    ? link(`${staffingUrl}/labour/${pending.id}`, `Decide budget ${pending.number} for ${pending.period} (${rupees(pending.amountMinor)})`, 'class="button" data-labour-pending')
    : `Budget ${e(pending.number)} for ${e(pending.period)} (${rupees(pending.amountMinor)}) is waiting for the Executive Officer.`}</p>` : '';
  if (!b) return `<div class="sb-budget" data-labour-budget><p class="sb-label">Contract-labour budget</p><p class="empty">No contract-labour budget is approved yet. Contract workers can be engaged once the Executive Officer approves one.</p>${waiting}</div>`;
  const left = b.amountMinor - b.committedMinor, used = b.amountMinor ? Math.min(100, Math.round(b.committedMinor * 100 / b.amountMinor)) : 0;
  return `<div class="sb-budget" data-labour-budget><div class="sb-budget-head"><p class="sb-label">Contract-labour budget ${e(b.period)}</p><p class="sb-dates">${e(b.periodFrom)} to ${e(b.periodTo)}</p></div>` +
    `<dl class="sb-figures"><div><dt>Approved</dt><dd>${rupees(b.amountMinor)}</dd></div><div><dt>Committed to workers</dt><dd>${rupees(b.committedMinor)}</dd></div>` +
    `<div><dt>Left to use</dt><dd class="sb-left" data-labour-left="${left}">${rupees(left)}</dd></div></dl>` +
    `<div class="sb-bar" role="img" aria-label="${used} percent of the budget committed"><span style="width:${used}%"></span></div>` +
    `<p class="sb-note">Daily rates: ${b.rates.map(r => `${e(r.label)} ${rupees(r.dailyMinor)}`).join(' · ')}. The temple can never go over this amount: an engagement that would pass it is refused. Regular staff pay is the government's and is not shown here.</p>${waiting}</div>`;
}
function labourWorkers(v: LabourView) {
  const live = v.engagements.filter(x => x.status === 'engaged');
  const rows = v.engagements.slice(0, 60).map(x => [`<b>${e(x.worker.name)}</b><br><small>${e(x.firm)}</small>`, `${e(x.trade)} · ${rupees(x.dailyMinor)} a day`,
    `${e(x.from)} to ${e(x.to)} (${x.status === 'engaged' ? x.days : x.actualDays} days)`, rupees(x.totalMinor), status(x.status),
    link(`${staffingUrl}/labour/${x.id}`, x.status === 'engaged' && v.can.engage ? 'End or close' : 'View', `class="button btn-secondary" data-engagement="${e(x.number)}"`)]);
  return `<p class="sb-note">${live.length} working now. Contract workers are engaged by the day at the approved daily rate.</p>` +
    table({ caption: 'Contract workers', head: ['Worker', 'Work', 'Days', 'Amount', 'Status', ''], attrs: 'data-labour-engagements', rows, empty: 'No contract workers engaged yet.' });
}
function labourHistory(v: LabourView) {
  return table({ caption: 'Contract-labour budgets', head: ['Number', 'Period', 'Amount', 'Committed', 'Status'], attrs: 'data-labour-budgets',
    rows: v.budgets.map(x => [link(`${staffingUrl}/labour/${x.id}`, caseNo(x.number)), `${e(x.period)} (${e(x.periodFrom)} to ${e(x.periodTo)})`, rupees(x.amountMinor), rupees(x.committedMinor), status(x.status)]),
    empty: 'No contract-labour budget proposed yet.' });
}
function labourDrawer(v: LabourView, c: string | undefined, name: string, ui: Ui) {
  const close = staffingUrl + '#contract-labour';
  if (c === 'budget-new') {
    // A financial year (1 April to 31 March) is filled in; daily rates are rows (work and ₹ a day), starting from the current rates.
    const y = Number(v.today.slice(0, 4)) + (v.today.slice(5) >= '04-01' ? (v.current ? 1 : 0) : (v.current ? 0 : -1));
    const rates = [...(v.current?.rates ?? []).map(r => [r.label, String(r.dailyMinor / 100)]), ['', ''], ['', '']].slice(0, Math.max(3, (v.current?.rates.length ?? 0) + 1));
    return panel('drawer-title', v.current ? 'Propose a budget' : 'Propose the contract-labour budget', name, close, form('/v1/contract-labour/budgets', 'labour-budget-new', k('clb') +
      `<p class="ap-intro">For a new year, or to change this year's. The Executive Officer approves it.</p>` +
      input('period', 'Year', `required maxlength="20" value="FY${y}-${String(y + 1).slice(2)}"`) + dateField('from', 'From', `${y}-04-01`) + dateField('to', 'To', `${y + 1}-03-31`) +
      input('amount', 'Budget for contract workers (₹)', `required inputmode="decimal" placeholder="2400000"${v.current ? ` value="${v.current.amountMinor / 100}"` : ''}`) +
      `<fieldset class="sb-rates" data-rate-rows><legend>Daily rates</legend>${rates.map(([label, daily], i) =>
        `<div class="sb-rate"><label>Work<input name="rate.label[]" maxlength="60" value="${e(label)}" placeholder="${i ? 'Mason' : 'Cleaner'}"${i ? '' : ' required'}></label>` +
        `<label>₹ a day<input name="rate.daily[]" inputmode="decimal" value="${e(daily)}" placeholder="${i ? '1100' : '750'}"${i ? '' : ' required'}></label></div>`).join('')}` +
      `<p class="hint">Leave a row empty to skip it.</p></fieldset>` +
      input('reason', 'Why (for the Executive Officer)', 'required minlength="5"'), 'Send to the Executive Officer'));
  }
  if (c === 'engage' && v.current) { const b = v.current; return panel('drawer-title', 'Engage a contract worker', name, close,
    `<p class="ap-intro">${rupees(b.amountMinor - b.committedMinor)} left in ${e(b.period)}. The amount is days × the trade's daily rate.</p>` +
    `<p class="hint">Daily rates: ${b.rates.map(r => `${e(r.label)} ${rupees(r.dailyMinor)}`).join(' · ')}. The cost is the number of days × the rate, and it must fit what is left.</p>` +
    form('/v1/contract-labour/engage', 'labour-engage', k('cle') + input('worker', 'Worker name', 'required maxlength="80" list="labour-workers"') +
      `<datalist id="labour-workers">${[...new Set(v.engagements.map(x => x.worker.name))].map(n => `<option value="${e(n)}">`).join('')}</datalist>` + input('firm', 'Contractor firm', 'required maxlength="80" list="labour-firms"') +
      `<datalist id="labour-firms">${[...new Set(v.engagements.map(x => x.firm))].map(n => `<option value="${e(n)}">`).join('')}</datalist>` +
      input('person', 'Sign-in name, if the worker has one (optional)', 'maxlength="80"') + select('trade', 'Trade', b.rates.map(r => [r.trade, `${r.label} (${rupees(r.dailyMinor)} a day)`] as [string, string])) +
      dateField('from', 'First day', v.today) + dateField('to', 'Last day', v.today), 'Engage')); }
  const x = v.budgets.find(y => y.id === c);
  if (x) return panel('drawer-title', `Contract-labour budget ${caseNo(x.number)}`, name, close, kvs([['Period', `${e(x.period)}: ${e(x.periodFrom)} to ${e(x.periodTo)}`], ['Status', status(x.status)],
      ['Budget', rupees(x.amountMinor)], ['Committed', rupees(x.committedMinor)], ['Proposed by', personInline(ui.dir, x.proposedBy)], ['Reason', e(x.reason)]]) +
    table({ caption: 'Daily rates', head: ['Code', 'Trade', 'Per day'], rows: x.rates.map(r => [e(r.trade), e(r.label), rupees(r.dailyMinor)]), empty: '' }) +
    (x.status === 'proposed' && v.can.approve && x.proposedBy !== v.personId ? section('Decide', form('/v1/contract-labour/budgets/decide', 'labour-budget-decide', hidden('budget', x.id) +
      select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5"'), 'Record decision')) : '') + history(x.history, ui));
  const g = v.engagements.find(y => y.id === c);
  if (g) return panel('drawer-title', `Engagement ${caseNo(g.number)}`, name, close, kvs([['Worker', e(g.worker.name)], ['Firm', e(g.firm)], ['Trade', e(g.trade)], ['Days', `${e(g.from)} to ${e(g.to)} (${g.days})`],
      ['Daily rate', rupees(g.dailyMinor)], ['Amount', rupees(g.totalMinor)], ['Status', status(g.status)]]) +
    (g.status === 'engaged' && v.can.engage ? section('Close', form('/v1/contract-labour/close', 'labour-close', hidden('engagement', g.id) + input('actualDays', 'Days actually worked', `required inputmode="numeric" value="${g.days}"`) +
      select('outcome', 'Outcome', [['complete', 'Work done'], ['cancel', 'Cancelled (nothing to pay)']]), 'Close engagement')) : '') + history(g.history, ui));
  return null;
}
type StaffView = Omit<Awaited<ReturnType<HospitalityServices['staffing']['overview']>>, 'place'>;
function staffBody(v: StaffView, _ui: Ui = {}) {
  const org = table({ caption: 'Units and positions', head: ['Code', 'Name', 'Kind', 'Reports to', 'Holder'], attrs: 'data-staffing-org', rows: v.org.map(o => [link(`${staffingUrl}/org/${o.id}`, o.code, `data-org="${e(o.code)}"`), e(o.name), e(o.kind), e(v.org.find(x => x.id === o.reportsTo)?.name ?? '—'), (o.holder?.personId ? personInline(_ui.dir, o.holder.personId) : e(o.kind === 'position' ? 'Vacant' : '—'))]), empty: 'No units or positions recorded.' });
  const dels = table({ caption: 'Delegations', head: ['Number', 'Delegate', 'Actions', 'Period', 'Status'], attrs: 'data-staffing-delegations', rows: v.delegations.map(d => [link(`${staffingUrl}/delegations/${d.id}`, caseNo(d.number), `data-delegation="${e(d.number)}"`), personInline(_ui.dir, d.delegate.personId), e(d.actions.map(permissionWords).join(', ')),
    `${e(d.from)} to ${e(d.to)}`, d.inForce ? chip('In force', 'ok') : d.expired ? chip('Expired', 'neutral') : status(d.status)]), empty: 'No delegations.' });
  const workers = v.workers.length || v.can.roster || v.can.org ? table({ caption: 'Workers', head: ['Code', 'Name', 'Category', 'Induction', 'Status'], attrs: 'data-staffing-workers', rows: v.workers.map(w => [link(`${staffingUrl}/workers/${w.id}`, w.code, `data-worker="${e(w.code)}"`), e(w.name), e(lbl(workerCategoryLabels, w.category)),
    w.category === 'volunteer' ? (w.inductionValid ? chip('Valid', 'ok') : chip('Needed', 'warn')) : '—', status(w.status)]), empty: 'No workers recorded.' }) : '<p class="empty">Workers are shown to the roster office and the executive officer.</p>';
  const shifts = table({ caption: 'Shifts', head: ['Number', 'Date', 'Time', 'Post', 'Assigned', 'Status'], attrs: 'data-staffing-shifts', rows: v.shifts.map(s => [link(`${staffingUrl}/shifts/${s.id}`, caseNo(s.number), `data-shift="${e(s.number)}" data-shift-status="${e(s.number)}:${s.status}"`), e(s.date), `${e(s.start)}–${e(s.end)}`, e(s.post), `${s.assigned.length}/${s.capacity}`, status(s.status)]), empty: 'No shifts.' });
  const payroll = v.can.payrollPropose || v.can.payrollApprove ? section('Payroll exports (synthetic demonstration format)', table({ caption: 'Payroll exports', head: ['Number', 'Period', 'Workers', 'Minutes', 'Status'], attrs: 'data-staffing-payroll', rows: v.payroll.map(p => [link(`${staffingUrl}/payroll/${p.id}`, caseNo(p.number), `data-payroll="${e(p.number)}" data-payroll-status="${e(p.number)}:${p.status}"`),
    `${e(p.periodFrom)} to ${e(p.periodTo)}`, String(p.totals.workers), String(p.totals.minutes), status(p.status)]), empty: 'No payroll exports.' })) : '';
  const budgets = v.budgets.length || v.can.budgetPropose ? section('Budgets', table({ caption: 'Budgets', head: ['Number', 'Period', 'Revision', 'Total', 'Status'], attrs: 'data-staffing-budgets', rows: v.budgets.map(x => [link(`${staffingUrl}/budgets/${x.id}`, caseNo(x.number), `data-budget="${e(x.number)}"`), e(x.period), String(x.revision), rupees(x.totalMinor), status(x.status)]), empty: 'No budgets.' })) : '';
  const buttons = (v.can.org ? button(`${staffingUrl}/org/new`, 'Add unit or position', 'data-new-org') + button(`${staffingUrl}/delegations/new`, 'Propose a delegation', 'data-new-delegation') + button(`${staffingUrl}/workers/new`, 'Register a worker', 'data-new-worker') : '') +
    (v.can.roster ? button(`${staffingUrl}/shifts/new`, 'Create a shift', 'data-new-shift') : '') + (v.can.payrollPropose ? button(`${staffingUrl}/payroll/new`, 'Propose payroll export', 'data-new-payroll') : '') + (v.can.budgetPropose ? button(`${staffingUrl}/budgets/new`, 'Propose a budget', 'data-new-budget') : '');
  return { actions: buttons, body: `${section('Organization', org)}${section('Delegations (acting arrangements)', dels)}${section('Workforce', workers)}${section('Shifts and attendance', shifts)}${payroll}${budgets}`,
    parts: { org, dels, workers, shifts, payroll, budgets } };
}
// ---------------------------------------------------------------- Staff work as cards (UI only)
// Each card is one thing a person can do now (or is waiting on), with the same form, fields and endpoint as the drawer it lifts.
const dateField = (name: string, label: string, value = '', required = true) => `<label>${e(label)} <input type="date" name="${e(name)}" value="${e(value)}"${required ? ' required' : ''}></label>`;
const timeField = (name: string, label: string, value = '') => `<label>${e(label)} <input type="time" name="${e(name)}" value="${e(value)}" required></label>`;
const attendanceChoices: [string, string][] = [['present', 'Present'], ['late', 'Late'], ['absent', 'Absent'], ['excused', 'On leave (excused)']];
function lastMonth(day: string): [string, string] {
  const [y, m] = day.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 2, 1)), to = new Date(Date.UTC(y, m - 1, 0));
  return [from.toISOString().slice(0, 10), to.toISOString().slice(0, 10)];
}
const niceDate = (d: string) => { const t = new Date(d + 'T00:00:00Z'); return Number.isNaN(+t) ? d : t.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC', ...(t.getUTCFullYear() !== new Date().getUTCFullYear() ? { year: 'numeric' } : {}) }); };
function delegableActions(ui: Ui) {
  const own = (ui.permissions ?? []).filter(p => p.includes('.') && !p.startsWith('staff.') && !p.startsWith('roster.')).sort();
  if (!own.length) return input('actions', 'Actions (permissions, separated by spaces)', 'required');
  // Grouped by area (assets, audit, finance...) so a long list reads as a few short ones.
  const groups = new Map<string, string[]>();
  for (const p of own) { const area = p.split('.')[0]; (groups.get(area) ?? groups.set(area, []).get(area)!).push(p); }
  const title = (a: string) => a.charAt(0).toUpperCase() + a.slice(1).replace(/-/g, ' ');
  return `<fieldset class="gp-actions"><legend>What they may do for you</legend><p class="gp-actions-note">Tick only what they need while you are away. Staff and roster administration cannot be handed over.</p>` +
    [...groups].map(([area, list]) => `<div class="gp-group" data-gp-area="${e(area)}"><b>${e(title(area))}</b>${list.map(p => `<label class="gp-check"><input type="checkbox" name="actions[]" value="${e(p)}"> ${e(permissionWords(p))}</label>`).join('')}</div>`).join('') + `</fieldset>`;
}
export function staffCards(v: StaffView, ui: Ui = {}, skip: string[] = []) {
  const dir = ui.dir, people = dir?.people ?? {}, me = v.personId;
  const cards: string[] = [], waiting: string[] = [];
  const workerName = (id: string) => { const w = v.workers.find(x => x.id === id); return w ? w.name : id; };
  const help = (roles: string[], what: string) => needHelp(roles, people, what);
  const approver = rolesWith('policy.approve', people, !!ui.eoFinal, ['appointed-administrator'])[0];
  const grantApprover = rolesWith('staff.assignment.approve', people, !!ui.eoFinal, ['grant-approver'])[0];
  const supervisorLead = rolesWith('staff.assignment.propose', people, !!ui.eoFinal, ['executive-officer'])[0];
  // Shift and attendance work (staff and shift supervisor).
  if (v.can.roster) {
    for (const s of v.shifts.filter(s => s.status === 'draft' && s.date >= v.today).slice(0, 4)) {
      const free = v.workers.filter(w => w.status === 'active' && !s.assigned.some(a => a.workerId === w.id));
      const names = s.assigned.map(a => workerName(a.workerId));
      const assign = s.assigned.length < s.capacity && free.length ? form('/v1/staffing/shifts/assign', 'staffing-assign', hidden('shift', s.id) +
        select('worker', 'Add a worker', free.map(w => [w.id, `${w.name} · ${lbl(workerCategoryLabels, w.category)}`] as [string, string])), 'Add to the shift') : '';
      const publish = s.assigned.length ? form('/v1/staffing/shifts/publish', 'staffing-publish', hidden('shift', s.id), 'Publish the shift', true) : '';
      cards.push(taskCard({ kind: 'shift-draft', eyebrow: 'Shift to fill', title: `${s.post}, ${niceDate(s.date)} ${s.start}–${s.end}`,
        text: `${s.assigned.length} of ${s.capacity} places filled${names.length ? ': ' + e(names.join(', ')) : ''}. Add the workers, then publish so they can see it.`,
        action: assign + publish, after: 'Published shifts appear for attendance on the day.', help: help([supervisorLead, 'executive-officer'], 'shift'),
        more: `<a data-opens-drawer href="${e(`${staffingUrl}/shifts/${s.id}`)}">Open shift ${e(s.number)}</a>` }));
    }
    for (const s of v.shifts.filter(s => s.status === 'published' && s.date <= v.today).slice(0, 4)) {
      const open = s.assigned.filter(a => !v.attendance.some(t => t.shiftId === s.id && t.workerId === a.workerId));
      if (!open.length) continue;
      const rows = open.map(a => `<div class="gov-att-row"><b>${e(workerName(a.workerId))}</b>` + form('/v1/staffing/attendance', 'staffing-attendance', k('att') + hidden('shift', s.id) + hidden('worker', a.workerId) +
        select('status', 'Attendance', attendanceChoices) + input('minutes', 'Minutes late (only if late)', 'inputmode="numeric"'), 'Save') + '</div>').join('');
      cards.push(taskCard({ kind: 'attendance', eyebrow: 'Mark attendance', title: `${s.post}, ${niceDate(s.date)} ${s.start}–${s.end}`,
        text: `${open.length} worker${open.length > 1 ? 's' : ''} still to mark. One line per person.`, action: rows, after: 'Attendance feeds the monthly payroll the accountant prepares.',
        help: help([supervisorLead, 'executive-officer'], 'shift'), more: `<a data-opens-drawer href="${e(`${staffingUrl}/shifts/${s.id}`)}">Open shift ${e(s.number)}</a>` }));
    }
    for (const w of v.workers.filter(w => w.category === 'volunteer' && w.status === 'active' && !w.inductionValid).slice(0, 3))
      cards.push(taskCard({ kind: 'induction', eyebrow: 'Volunteer induction', title: `Record ${w.name}’s induction`, text: 'Volunteers need a valid induction before shifts that ask for one.',
        action: form('/v1/staffing/workers/induct', 'staffing-induct', hidden('worker', w.id) + input('topics', 'What you covered', 'required minlength="5" value="Safety, crowd handling, temple conduct"') + dateField('completedOn', 'Done on', v.today, false), 'Record induction') }));
    cards.push(taskCard({ kind: 'shift-new', eyebrow: 'Plan a shift', title: 'Create a shift', text: 'Pick the day, time and post. You add the workers next.',
      action: form('/v1/staffing/shifts', 'staffing-shift-new', k('shf') + dateField('date', 'Day', v.today) + timeField('start', 'Starts', '06:00') + timeField('end', 'Ends', '14:00') +
        input('post', 'Post (where they work)', 'required maxlength="80" placeholder="Main gate"') + input('capacity', 'How many people', 'required inputmode="numeric" value="1"') +
        `<label class="gp-check"><input type="checkbox" name="needsInduction" value="true"> Volunteers need a valid induction</label>`, 'Create shift'), tone: 'now' }));
  }
  // Office set-up (Executive Officer, staff records officer).
  if (v.can.org) {
    const vacant = v.org.filter(o => o.kind === 'position' && o.status === 'active' && !o.holder).slice(0, 3);
    const pick = personOptions(dir);
    for (const o of vacant) cards.push(taskCard({ kind: 'vacant', eyebrow: 'Position empty', title: `Who is the ${o.name}?`, text: 'Pick the person who holds this position.',
      action: form('/v1/staffing/org/hold', 'staffing-hold', hidden('position', o.id) + personPicker('person', 'Person', pick, input('person', 'Person id', 'maxlength="64"')), 'Set holder') }));
    if (v.org.some(o => o.kind === 'position')) {
      const registered = new Set(v.workers.map(w => (w as { personId?: string }).personId).filter(Boolean));
      const notYet = personOptions(dir, undefined, [...registered] as string[]);
      if (notYet.length) cards.push(taskCard({ kind: 'worker-new', eyebrow: 'Register staff', title: 'Add a worker to the roster', text: 'Only registered workers can be put on shifts and paid.',
        action: `<a class="button path-action" data-opens-drawer href="${e(`${staffingUrl}/workers/new`)}">Register a worker →</a>`, tone: 'now' }));
    }
  }
  // Delegations.
  for (const d of v.delegations.filter(d => d.status === 'proposed')) {
    const text = `${e(nameOf(dir, d.delegate.personId))} would act for ${e(nameOf(dir, d.delegator?.personId ?? (d as { proposedBy?: string }).proposedBy))} from ${e(niceDate(d.from))} to ${e(niceDate(d.to))}: ${e(d.actions.map(permissionWords).join(', '))}.`;
    if (v.can.delegationApprove) cards.push(taskCard({ kind: 'delegation-decide', eyebrow: 'Needs your decision', title: `Acting arrangement ${caseNo(d.number)}`, text,
      people: peopleCards(dir, [{ id: d.delegate.personId, heading: 'Would act' }]),
      action: form('/v1/staffing/delegations/decide', 'staffing-delegation-decide', hidden('delegation', d.id) + select('decision', 'Your decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="500" value="Checked the order and the dates."'), 'Record decision'),
      after: 'Once approved, the person who delegates switches the acting assignment on.' }));
    else if ((d as { proposedBy?: string }).proposedBy === me) waiting.push(taskCard({ kind: 'delegation-wait', eyebrow: 'Waiting for approval', title: `Acting arrangement ${caseNo(d.number)}`, text, tone: 'wait',
      people: peopleCards(dir, [{ role: grantApprover, heading: 'Approves next' }]), help: help([grantApprover], 'acting arrangement') }));
  }
  for (const d of v.delegations.filter(d => d.status === 'active' && !d.granted && d.delegator?.personId === me))
    cards.push(taskCard({ kind: 'delegation-activate', eyebrow: 'Approved: switch it on', title: `Let ${nameOf(dir, d.delegate.personId)} act for you`, text: `From ${e(niceDate(d.from))} to ${e(niceDate(d.to))}.`,
      action: form('/v1/staffing/delegations/activate', 'staffing-delegation-activate', hidden('delegation', d.id), 'Switch on the acting assignment') }));
  // Payroll.
  const proposedPay = v.payroll.filter(p => p.status === 'proposed');
  for (const p of proposedPay) {
    const text = `${e(niceDate(p.periodFrom))} to ${e(niceDate(p.periodTo))}: ${p.totals.workers} workers, ${p.totals.shifts} shifts, ${Math.round(p.totals.minutes / 60)} hours.`;
    if (v.can.payrollApprove) cards.push(taskCard({ kind: 'payroll-decide', eyebrow: 'Needs your decision', title: `Payroll ${caseNo(p.number)}`, text,
      action: form('/v1/staffing/payroll/decide', 'staffing-payroll-decide', hidden('payroll', p.id) + select('decision', 'Your decision', [['approve', 'Approve and issue'], ['reject', 'Send back']]) + input('note', 'Note', 'required minlength="5" value="Checked the hours against attendance."'), 'Record decision'),
      after: 'When approved, the accountant downloads the file for the pay run.', more: `<a data-opens-drawer href="${e(`${staffingUrl}/payroll/${p.id}`)}">See every worker’s hours</a>` }));
    else if (v.can.payrollPropose) waiting.push(taskCard({ kind: 'payroll-wait', eyebrow: 'Waiting for approval', title: `Payroll ${caseNo(p.number)}`, text, tone: 'wait',
      people: peopleCards(dir, [{ role: approver, heading: 'Approves next' }]), help: help([approver], 'payroll') }));
  }
  if (v.can.payrollPropose) {
    for (const p of v.payroll.filter(p => p.status === 'issued').slice(0, 1)) cards.push(taskCard({ kind: 'payroll-download', eyebrow: 'Ready', title: `Payroll ${caseNo(p.number)} is approved`, tone: 'done',
      text: `${e(niceDate(p.periodFrom))} to ${e(niceDate(p.periodTo))}.`, action: `<a class="button" data-payroll-download href="/v1/staffing/payroll/file?id=${e(p.id)}">Download the payroll file</a>` }));
    if (!proposedPay.length) { const [from, to] = lastMonth(v.today);
      cards.push(taskCard({ kind: 'payroll-new', eyebrow: 'Monthly', title: 'Prepare payroll', text: 'Adds up attendance for the dates you choose. Last month is filled in.',
        action: form('/v1/staffing/payroll', 'staffing-payroll-new', k('pay') + dateField('from', 'From', from) + dateField('to', 'To', to), 'Prepare payroll'),
        after: `${e(roleName(approver))} approves it; then you download the file.`, people: peopleCards(dir, [{ role: approver, heading: 'Approves next' }]) })); }
  }
  // Budgets.
  for (const b of v.budgets.filter(b => b.status === 'proposed')) {
    const text = `${e(b.period)}, revision ${b.revision}: ${rupees(b.totalMinor)} in total.`;
    if (v.can.budgetApprove) cards.push(taskCard({ kind: 'budget-decide', eyebrow: 'Needs your decision', title: `Budget ${caseNo(b.number)}`, text,
      action: `<a class="button path-action" data-opens-drawer href="${e(`${staffingUrl}/budgets/${b.id}`)}">Check the lines and decide →</a>` }));
    else if (v.can.budgetPropose) waiting.push(taskCard({ kind: 'budget-wait', eyebrow: 'Waiting for approval', title: `Budget ${caseNo(b.number)}`, text, tone: 'wait',
      people: peopleCards(dir, [{ role: approver, heading: 'Approves next' }]), help: help([approver], 'budget') }));
  }
  if (v.can.budgetPropose && !v.budgets.some(b => b.status === 'proposed' || b.status === 'approved'))
    cards.push(taskCard({ kind: 'budget-new', eyebrow: 'Once a year', title: 'Propose the budget', text: 'List each budget line with its amount. You can revise it later.',
      action: `<a class="button path-action" data-opens-drawer href="${e(`${staffingUrl}/budgets/new`)}">Propose a budget →</a>`, people: peopleCards(dir, [{ role: approver, heading: 'Approves next' }]) }));
  if (v.can.actuals) for (const b of v.budgets.filter(b => b.status === 'approved').slice(0, 1))
    cards.push(taskCard({ kind: 'budget-actual', eyebrow: 'When money is spent', title: `Record spending against ${b.period}`, text: 'Add each payment against its budget line so the remaining amount stays right.',
      action: `<a class="button path-action" data-opens-drawer href="${e(`${staffingUrl}/budgets/${b.id}`)}">Record spending →</a>` }));
  const keep = (c: string) => !skip.some(kind => c.includes(`data-gov-card="${kind}"`));
  return cardList('Your work today', 'One card for each thing you can do now. Everything else is on its own page below.', cards.filter(keep), 'Nothing needs you right now.') +
    cardList('Waiting on others', 'Things you sent, with the person who has them now.', waiting);
}

function shiftDrawer(s: StaffView['shifts'][number], v: StaffView, name: string) {
  const workerOf = (id: string) => v.workers.find(w => w.id === id);
  const assigned = table({ caption: 'Assigned workers', head: ['Worker', 'Attendance'], attrs: 'data-shift-assigned', rows: s.assigned.map(a => {
    const w = workerOf(a.workerId), rec = v.attendance.find(t => t.shiftId === s.id && t.workerId === a.workerId);
    const act = rec ? `${status(rec.status)} ${rec.minutes} min${rec.corrections.length ? ` (${rec.corrections.length} correction${rec.corrections.length > 1 ? 's' : ''})` : ''}` +
      (v.can.roster && !rec.exportId ? form('/v1/staffing/attendance/correct', 'staffing-attendance-correct', hidden('attendance', rec.id) + select('status', 'Corrected status', [['present', 'Present'], ['late', 'Late'], ['absent', 'Absent'], ['excused', 'Excused']], rec.status) + input('minutes', 'Minutes (late only)', `inputmode="numeric" value="${rec.status === 'late' ? rec.minutes : ''}"`) + input('reason', 'Reason for the correction', 'required minlength="10"'), 'Correct', true) : '')
      : s.status === 'published' && v.can.roster ? form('/v1/staffing/attendance', 'staffing-attendance', k('att') + hidden('shift', s.id) + hidden('worker', a.workerId) + select('status', 'Status', [['present', 'Present'], ['late', 'Late'], ['absent', 'Absent'], ['excused', 'Excused']]) + input('minutes', 'Minutes (late only)', 'inputmode="numeric"').replace(' required', ''), 'Record') : '—';
    return [e(w ? `${w.code} ${w.name}` : a.workerId), act];
  }), empty: 'Nobody assigned yet.' });
  const availableWorkers = v.workers.filter(w => w.status === 'active' && !s.assigned.some(a => a.workerId === w.id));
  const assign = v.can.roster && s.status !== 'cancelled' && s.assigned.length < s.capacity && availableWorkers.length > 0
    ? section('Assign a worker', form('/v1/staffing/shifts/assign', 'staffing-assign', hidden('shift', s.id) +
      select('worker', 'Worker', availableWorkers.map(w => [w.id, `${w.code} ${w.name} (${w.category})`] as [string, string])), 'Assign'))
    : '';
  const publish = v.can.roster && s.status === 'draft' ? form('/v1/staffing/shifts/publish', 'staffing-publish', hidden('shift', s.id), 'Publish the shift', true) : '';
  return panel('drawer-title', caseNo(s.number), name, staffingUrl, `<span data-shift-status="${e(s.number)}:${s.status}"></span>${kvs([['When', `${e(s.date)} ${e(s.start)}–${e(s.end)} (${s.hours} h)`], ['Post', e(s.post)], ['Status', status(s.status)], ['Induction', s.needsInduction ? 'Volunteers need a valid induction' : 'Not required']])}${assigned}${assign}${publish}`);
}

// ======================== Ministry ========================
export async function governanceMinistryPage(h: HospitalityServices, session: string, [b, c]: (string | undefined)[], onlyTemple?: string, ui: Ui = {}): Promise<Routed> {
  const g = h.governance;
  const all = await g.ministryView(session);
  const v = onlyTemple ? { ...all, rows: all.rows.filter(r=>r.temple.id===onlyTemple) } : all;
  if (onlyTemple && !v.rows.length) return null;
  const rows = v.rows.map(r => [link(`${ministryGovernanceUrl}/temples/${r.temple.id}`, r.temple.name, `data-ministry-governance="${e(r.temple.id)}"`), e(districtName(r.temple.jurisdiction)), r.module === 'active' ? chip('Active', 'ok') : chip(r.module.replace('_', ' '), 'neutral'),
    r.module !== 'active' ? 'Inactive' : r.inspections.due ? 'Due' : 'Up to date',
    `${r.cases.open} open · ${r.cases.overdueReview + r.cases.overdueDecision} overdue`, `${r.orders.inForce} in force · ${r.orders.stayed} stayed`, `${r.directions.open} open · ${r.directions.overdue} overdue`, `${r.findings.open} open · ${r.findings.overdue} overdue`,
    r.body.committee ? e(r.body.committee.number) + (r.body.committee.ending ? ' ' + chip('term ending', 'warn') : '') : r.body.appointment ? e(r.body.appointment.number) : r.body.administratorRequired ? chip('Administrator required', 'danger') : '—']);
  const classic = { id: 'page-title', title: 'Governance oversight', subtitle: placeName(v.scope.stateScope) + (v.scope.jurisdiction ? ' · ' + placeName(v.scope.jurisdiction) : ''), close: '/ministry', body:
    `<p>${v.officer ? button(`${ministryGovernanceUrl}/cases`, 'My case work', 'data-case-work', false) : ''}${v.can.draft ? button(`${ministryGovernanceUrl}/cases/new`, 'Draft a case', 'data-new-case') + button(`${ministryGovernanceUrl}/orders/new`, 'Record a court order', 'data-new-court-order') : ''}${v.can.inspect ? button(`${ministryGovernanceUrl}/inspections/new`, 'Record an inspection', 'data-new-inspection') : ''}</p>` +
    section('Temples in scope', table({ caption: 'Temples in scope', head: ['Temple', 'District', 'Module', 'Inspection', 'Cases', 'Court orders', 'Directions', 'Findings', 'Governing body'], attrs: 'data-ministry-governance-temples', rows, empty: 'No temples in scope.' }), { id: 'inspection-schedule' }) +
    (v.pending.length ? `<p class="note">Some of the rules on these pages are still proposed values. Each needs a decision from the department before the live system uses it.</p>` : '') };
  const cards = ui.dir && !onlyTemple ? await ministryCards(g, session, v, ui) : '';
  const main = drawer(cards ? { ...classic, body: cards + `<details class="path-more gov-more"><summary>More details: every temple in scope, with counts</summary><div class="path-more-body">${classic.body}</div></details>` } : classic);
  if (!b) return { main };
  const templeField = onlyTemple
    ? hidden('temple', onlyTemple) + '<p>Temple · ' + e(v.rows[0].temple.name) + '</p>'
    : select('temple', 'Temple', v.rows.map(r => [r.temple.id, r.temple.name] as [string, string]));
  const choicesFor = (temple?: string) => g.choices(session, { temple });
  if (b === 'cases' && c === 'new') return { main, drawer: panel('drawer-title', 'Draft a case', 'Government case file', ministryGovernanceUrl, form('/v1/governance/cases', 'governance-case-new', k('case') + templeField + select('kind', 'Kind', caseKindLabels) +
    input('subject', 'Subject', 'required minlength="5" maxlength="160"') + area('summary', 'Summary', 'What the case is about'), 'Draft case')) };
  if (b === 'cases' && !c) { const w = await g.caseWork(session); return { main, drawer: caseWorkDrawer(w) }; }
  if (b === 'cases' && c) { const d = await optional(() => g.caseDetail(session, c)); return d ? { main, drawer: caseDrawer(d, d.case.templeName, ministryGovernanceUrl + '/cases', { ...ui, dir: directory(ui.dir?.people ?? {}, await (ui.templePeople?.(d.case.institution) ?? Promise.resolve({}))) }) } : null; }
  if (b === 'orders' && c === 'new') return { main, drawer: panel('drawer-title', 'Record a court order', 'Court orders', ministryGovernanceUrl, form('/v1/governance/court-orders', 'governance-order-new', k('co') + templeField +
    input('court', 'Court', 'required maxlength="120"') + input('courtCaseNumber', 'Court case number', 'required') + select('kind', 'Kind', courtKindLabels) + input('orderDate', 'Order date (YYYY-MM-DD)', 'required pattern="\\d{4}-\\d{2}-\\d{2}"') + input('parties', 'Parties', 'required') +
    area('summary', 'Summary of the order', 'What the court ordered') + area('directions', 'Directions (one per line: text | days | temple or ministry)', '', false), 'Record order')) };
  if (b === 'orders' && c) { const d = await optional(() => g.courtOrder(session, c)); return d ? { main, drawer: courtOrderDrawer(d, d.order.number, ministryGovernanceUrl) } : null; }
  if (b === 'inspections' && c === 'new') return { main, drawer: panel('drawer-title', 'Record an inspection', 'Inspections', ministryGovernanceUrl, form('/v1/governance/inspections', 'governance-inspection-new', k('ins') + templeField +
    input('scope', 'Scope of the inspection', 'required minlength="5"') + area('summary', 'Summary', 'What the inspection found overall') + area('findings', 'Findings (one per line: category | severity | text)', 'records | minor | Visitor register not signed daily', false), 'Record inspection')) };
  if (b === 'directions' && c) { const d = await optional(() => g.direction(session, c)); return d ? { main, drawer: directionDrawer(d, d.direction.number, ministryGovernanceUrl + '/cases') } : null; }
  if (b === 'temples' && c) { const t = await optional(() => g.ministryTemple(session, c)); return t ? { main, drawer: ministryTempleDrawer(t) } : null; }
  void choicesFor;
  return null;
}
type CaseWork = Awaited<ReturnType<HospitalityServices['governance']['caseWork']>>;
type MinistryView = Awaited<ReturnType<HospitalityServices['governance']['ministryView']>>;
// The officer's work as cards, one per case that needs them, each with its one action inline and the people named (Phase 1).
async function ministryCards(g: HospitalityServices['governance'], session: string, v: MinistryView, ui: Ui) {
  const w = v.officer || v.can.draft ? await g.caseWork(session).catch(() => null) : null;
  const dir = ui.dir;
  const eoOf = async (institution: string) => directory(await (ui.templePeople?.(institution) ?? Promise.resolve({} as People)));
  const kindText = (kind: string) => lbl(caseKindLabels, kind);
  const cards: string[] = [];
  const steps: [keyof Pick<CaseWork, 'toRoute' | 'toReview' | 'toAdvise' | 'toDecide'>, string, 'route' | 'review' | 'advise' | 'decide', string][] = [
    ['toRoute', 'Needs you to send it to a reviewer', 'route', 'The reviewer checks the file and recommends. You will see the case again only if it comes back.'],
    ['toReview', 'Needs your review', 'review', 'Your recommendation goes to the deciding officer (and to the parishat first, for cases that need their advice).'],
    ['toAdvise', 'Needs your advice', 'advise', 'When enough parishat members have advised, the case goes to the deciding officer.'],
    ['toDecide', 'Needs your decision', 'decide', 'The order is issued at once. For a committee, the people you name can start their committee work the same day.'],
  ];
  for (const [list, eyebrow, action, after] of steps) {
    for (const x of (w?.[list] ?? []).slice(0, 6)) {
      const d = await g.caseDetail(session, x.id).catch(() => null);
      if (!d) continue;
      const local = await eoOf(x.institution);
      const f = caseForms(d, { ...ui, dir: directory(dir?.people ?? {}, local.people) });
      if (!f[action]) continue;
      const asked = peopleCards(local, [{ role: 'executive-officer', heading: 'Temple’s Executive Officer' }]);
      const drafted = d.case.history?.find(h => h.action === 'drafted')?.by;
      const by = drafted ? peopleCards(dir, [{ id: drafted, role: 'department-secretariat', heading: 'Drafted by' }]) : '';
      cards.push(taskCard({ kind: 'case-' + action, eyebrow, title: x.subject, tone: 'now',
        text: `${e(x.templeName)} · case ${e(caseNo(x.number))} · ${e(kindText(x.kind))}${x.dueOn ? ' · due ' + e(niceDate(x.dueOn)) : ''}`,
        people: `<div class="person-grid gov-pair">${asked.replace(/^<div class="person-grid">|<\/div>$/g, '')}${by.replace(/^<div class="person-grid">|<\/div>$/g, '')}</div>`,
        action: f[action], after: e(after), help: needHelp(['department-secretariat'], dir?.people ?? {}, 'case'),
        more: `<p><a data-opens-drawer href="${ministryGovernanceUrl}/cases/${e(x.id)}">Open the full case file and its history</a></p>` }));
    }
  }
  // The secretariat: temples with the module open but no committee, no administrator and no case to set one up. Drafting the case is
  // the same form as "Draft a case", with the kind, subject and summary filled in (all editable).
  if (v.can.draft && w) {
    const open = new Set(w.inProgress.filter(x => x.kind === 'committee-constitution' || x.kind === 'administrator-appointment').map(x => x.institution));
    for (const r of v.rows.filter(r => r.module === 'active' && !r.body.committee && !r.body.appointment && !open.has(r.temple.id)).slice(0, 6)) {
      const local = await eoOf(r.temple.id);
      const subject = 'Constitute the managing committee of ' + r.temple.name;
      const fields = hidden('temple', r.temple.id) + select('kind', 'Kind of case', caseKindLabels, 'committee-constitution') +
        `<label>Subject <input name="subject" required minlength="5" maxlength="160" value="${e(subject)}" autocomplete="off"></label>` +
        `<label>Summary <textarea name="summary" rows="3" required>${e(r.temple.name + ' has opened Staff and governance and has no managing committee or administrator. Constitute the committee.')}</textarea></label>`;
      cards.push(taskCard({ kind: 'case-draft', eyebrow: 'Temple has no committee', title: r.temple.name + ' needs a managing committee', tone: 'now',
        text: 'Staff and governance is open at this temple, but nobody can propose or vote on a resolution until a committee or an administrator is in force.',
        people: peopleCards(local, [{ role: 'executive-officer', heading: 'Executive Officer' }]),
        action: form('/v1/governance/cases', 'governance-case-new', k('case') + fields, 'Draft the case'),
        after: 'The case opens as a draft on your desk. Then send it to a reviewer: ' + (dir?.people['jurisdiction-reviewer']?.map(p => e(p.name)).join(', ') || 'a jurisdiction reviewer') + '.' }));
    }
  }
  // Cases on your docket that wait on someone else: who has each one now, with their phone, and what holds it up.
  const acted = new Set(steps.flatMap(([list]) => (w?.[list] ?? []).map(x => x.id)));
  const waiting: string[] = [];
  for (const x of (w?.inProgress ?? []).filter(x => !acted.has(x.id)).slice(0, 6)) {
    const roles = caseHolders(x.status);
    const reviewer = x.status === 'routed' && x.reviewer ? [{ id: x.reviewer, role: 'jurisdiction-reviewer', heading: 'With' }] : roles.map(role => ({ role, heading: 'With' }));
    let held = '';
    if (x.status === 'advice') {
      const d = await g.caseDetail(session, x.id).catch(() => null);
      const given = d?.case.advice?.votes.length ?? 0, quorum = d?.settings.adviceQuorum ?? 0;
      const members = new Set([...(dir?.people['state-parishat-member'] ?? []), ...(dir?.people['district-parishat-member'] ?? [])].map(p => p.login)).size;
      held = `${given} of ${quorum} parishat members have advised.` + (members < quorum ? ` Only ${members} ${members === 1 ? 'person holds' : 'people hold'} a parishat (advisory council) role here, so the case cannot reach ${quorum}: ask the Ministry office to add a parishat member for this case.` : '');
    }
    waiting.push(taskCard({ kind: 'case-waiting', eyebrow: 'Waiting on ' + (roles.map(roleName).join(' or ') || 'others'), title: x.subject, tone: 'wait',
      text: `${e(x.templeName)} · case ${e(caseNo(x.number))} · ${e(statusText(x.status))}${x.dueOn ? ' · due ' + e(niceDate(x.dueOn)) : ''}${held ? '<br><strong data-advice-shortfall>' + e(held) + '</strong>' : ''}`,
      people: peopleCards(dir, reviewer), help: needHelp(roles, dir?.people ?? {}, 'case'),
      more: `<p><a data-opens-drawer href="${ministryGovernanceUrl}/cases/${e(x.id)}">Open the full case file and its history</a></p>` }));
  }
  const lead = cards.length ? 'Each card is one case or temple that needs you now, with the person to call.' : 'Nothing needs you right now.';
  if (waiting.length) return cardList('Your work today', lead, cards, 'Nothing needs you right now.') + cardList('Waiting on others', 'Cases you are part of that someone else holds now.', waiting);
  return cardList('Your work today', lead, cards, 'Nothing needs you right now. Cases you are part of are on their own page.');
}
function caseWorkDrawer(w: CaseWork) {
  const list = (id: string, title: string, rows: CaseWork['toRoute']) => section(title, table({ caption: title, head: ['Case', 'Temple', 'Subject', 'Due'], attrs: `data-casework="${e(title)}"`, rows: rows.map(x => [link(`${ministryGovernanceUrl}/cases/${x.id}`, caseNo(x.number), `data-case="${e(x.number)}" data-case-status="${e(x.number)}:${x.status}"`), e(x.templeName), e(x.subject), e(x.dueOn ?? '—')]), empty: 'None.' }), { id });
  return panel('drawer-title', 'My case work', 'Cases waiting for you', ministryGovernanceUrl, list('route', 'To route', w.toRoute) + list('review', 'To review', w.toReview) + list('advise', 'To advise', w.toAdvise) + list('decide', 'To decide', w.toDecide) + list('progress', 'In progress', w.inProgress) +
    section('Directions to verify', table({ caption: 'Directions to verify', head: ['Direction', 'Text'], rows: w.toVerify.map(d => [link(`${ministryGovernanceUrl}/directions/${d.id}`, caseNo(d.number), `data-direction="${e(d.number)}"`), e(d.text)]), empty: 'None.' }), { id: 'verify' }) +
    section('Court orders', table({ caption: 'Court orders', head: ['Order', 'Court', 'Case', 'Status'], rows: w.courtOrders.map(o => [link(`${ministryGovernanceUrl}/orders/${o.id}`, caseNo(o.number), `data-court-order="${e(o.number)}" data-court-order-status="${e(o.number)}:${o.status}"`), e(o.court), e(o.courtCaseNumber), status(o.status)]), empty: 'None.' })));
}
function ministryTempleDrawer(t: Awaited<ReturnType<HospitalityServices['governance']['ministryTemple']>>) {
  return panel('drawer-title', t.temple.name, 'Governance in this temple (restricted view)', ministryGovernanceUrl, section('Cases', table({ caption: 'Cases', head: ['Number', 'Kind', 'Status'], rows: t.cases.map(c => [link(`${ministryGovernanceUrl}/cases/${c.id}`, caseNo(c.number)), e(lbl(caseKindLabels, c.kind)), status(c.status)]), empty: 'None.' })) +
    section('Court orders', table({ caption: 'Court orders', head: ['Number', 'Court', 'Status'], rows: t.orders.map(o => [link(`${ministryGovernanceUrl}/orders/${o.id}`, caseNo(o.number)), e(o.court), status(o.status)]), empty: 'None.' })) +
    section('Findings', table({ caption: 'Findings', head: ['Number', 'Source', 'Severity', 'Status'], rows: t.findings.map(f => [e(caseNo(f.number)), e(f.source), e(f.severity), f.overdue ? chip('Overdue', 'danger') : status(f.status)]), empty: 'None.' })));
}
