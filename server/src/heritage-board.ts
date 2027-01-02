// Jewellery & Heritage (module 15) pages in the E-tickets and Donations look: the Today board for the administrator, the EO and the approvers, "My work"
// for the people who do the work, and the shared pieces of the short job pages (Ornaments, Valuation, Rituals, Inspections, Insurance, Incidents,
// History). Presentation only: every button opens a full page that holds the same form, and every form posts the same fields to the same endpoint
// (src/heritage.ts, src/heritage-ops.ts authorize and decide everything). Nothing here decides.
//
// Approvals: whoever may decide an item (the EO of an EO-final temple, or the person holding the approval power, with the amount inside their
// limit) sees the decision buttons on this page, on the item's own page, and in the bell. The person who asked never decides their own request: they
// see who it is waiting for, by name and phone.
import { escapeHtml } from './drawer.ts';
import { chip } from './layout.ts';
import { btn, card, dark, job, plural, tile } from './amenities-board.ts';
import { approverRoles, authoriserRoles, dueText, holders, issueWords, nameOf, whoLine } from './heritage-path.ts';
import type { Directory } from './heritage-path.ts';
import { phoneHref, phoneText } from './eticket-path.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { rupees } from './fund-policy.ts';

const e = escapeHtml;
type Ops = NonNullable<HospitalityServices['heritageOps']>;
export type HeritageView = Awaited<ReturnType<Ops['overview']>>;
export const heritageHome = '/temple/heritage';
export const registerUrl = heritageHome + '/register';
export const workUrl = heritageHome + '/work';
export const valuationUrl = heritageHome + '/valuation';
export const ritualsUrl = heritageHome + '/rituals';
export const inspectionsUrl = heritageHome + '/inspections';
export const insuranceUrl = heritageHome + '/insurance';
export const incidentsUrl = heritageHome + '/incidents';
export const historyUrl = heritageHome + '/history';
export const newOrnamentUrl = heritageHome + '/new';
export const itemUrl = (id: string) => heritageHome + '/items/' + encodeURIComponent(id);
export const issueUrl = (id: string) => heritageHome + '/issues/' + encodeURIComponent(id);
export const inspectionUrl = (id: string) => heritageHome + '/inspections/' + encodeURIComponent(id);
export const discrepancyUrl = (id: string) => heritageHome + '/discrepancies/' + encodeURIComponent(id);
export const coverageUrl = (id: string) => heritageHome + '/coverages/' + encodeURIComponent(id);
export const incidentUrl = (id: string) => heritageHome + '/incidents/' + encodeURIComponent(id);
export const money = (minor?: number) => minor === undefined ? '—' : rupees(minor);
const words = (s: string) => s.replace(/[_-]/g, ' ');
const firstName = (name: string) => name.split(' ')[0] ?? name;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const unusable = ['disposed', 'written_off'];

// ---- Who approves, by name and phone ----
// The EO (of an EO-final temple the only approver) or the named holders of the approving roles, never the people the rules exclude.
const eoPerson = (dir?: Directory) => (dir?.people['executive-officer'] ?? []).find(p => !p.you) ?? (dir?.people['executive-officer'] ?? [])[0];
export function approverWords(dir: Directory | undefined, roles: string[], not: (string | undefined)[] = []) {
  const list = holders(dir, roles, not).slice(0, 2);
  if (!list.length) { const eo = eoPerson(dir); return eo ? e(eo.name) + ' (EO)' : 'the Executive Officer'; }
  return list.map(({ p, role }) => { const phone = p.phone ? ` · <a href="${e(phoneHref(p.phone))}">☎ ${e(phoneText(p.phone))}</a>` : ''; return `${e(p.name)}${role === 'executive-officer' ? ' (EO)' : ''}${phone}`; }).join(' or ');
}
const authorisers = (dir: Directory | undefined, not: (string | undefined)[]) => approverWords(dir, authoriserRoles(dir?.eoFinal), not);
const approvers = (dir: Directory | undefined, not: (string | undefined)[]) => approverWords(dir, approverRoles(dir?.eoFinal), not);

// ---- What waits for this person ----
export type Todo = { kind: string; attr: string; title: string; detail: string; href: string; action: string; urgent?: boolean; decide?: [string, string] };
export function todoItems(v: HeritageView, dir?: Directory): Todo[] {
  const me = v.personId, pending = new Set(v.pendingDecisions), out: Todo[] = [];
  const byId = new Map(v.items.map(x => [x.id, x]));
  const name = (id: string, fallback: string) => byId.get(id)?.description ?? fallback;
  const who = (login?: string) => nameOf(dir, login) || 'a colleague';
  // Decisions (the same ones the bell lists): the buttons open the record's own page, where the form with its short note is.
  for (const i of v.issues) if (i.status === 'requested' && pending.has(i.id))
    out.push({ kind: 'authorise', attr: 'authorise:' + i.number, title: `Authorise ${name(i.valuableId, i.registerNumber)} for ${i.occasion}`, detail: `Asked by ${who(i.requestedBy)}. It goes out ${dueText(i.outAt)}. Nothing leaves the strongroom until you decide.`, href: issueUrl(i.id), action: 'Authorise or refuse', decide: ['Authorise', 'Refuse'] });
  for (const x of v.items) if (pending.has(x.id)) {
    const p = x.valuations?.findLast(y => y.status === 'pending');
    out.push({ kind: 'revaluation', attr: 'revaluation:' + (x.registerNumber ?? x.id), title: `New value for ${x.description}: ${money(p?.valueMinor)}`, detail: `Proposed by ${who(p?.by)}${x.valuation ? `; it is ${money(x.valuation.valueMinor)} now` : ''}. “${p?.basis ?? ''}”`, href: itemUrl(x.id), action: 'Approve or reject', decide: ['Approve', 'Reject'] });
  }
  for (const c of v.coverages) if (c.status === 'proposed' && pending.has(c.id))
    out.push({ kind: 'cover', attr: 'cover:' + c.number, title: `Insurance cover with ${c.insurerName}: ${money(c.sumInsuredMinor)}`, detail: `Asked by ${who(c.proposedBy)}. ${c.startDay} to ${c.endDay}. It is bound with the insurer only after you approve.`, href: coverageUrl(c.id), action: 'Approve or refuse', decide: ['Approve', 'Refuse'] });
  for (const d of v.discrepancies) if (d.status === 'responded' && pending.has(d.id))
    out.push({ kind: 'discrepancy-decide', attr: 'discrepancy-decide:' + d.number, title: `${name(d.valuableId, d.registerNumber)}: ${words(d.kind)} answered`, detail: `Answered by ${who(d.response?.by ?? d.owner)}. Read the answer, then close it or send it back.`, href: discrepancyUrl(d.id), action: 'Decide', decide: ['Close it', 'Send it back'] });
  for (const i of v.inspections) if (i.status === 'submitted' && pending.has(i.id))
    out.push({ kind: 'countersign', attr: 'countersign:' + i.number, title: `Countersign inspection ${i.number}`, detail: `Asked by ${who(i.inspector)}, who checked ${i.lines.length} ornament${i.lines.length === 1 ? '' : 's'}. Read the lines, then countersign or return it.`, href: inspectionUrl(i.id), action: 'Countersign or return', decide: ['Countersign', 'Return it'] });
  for (const i of v.incidents) if (pending.has(i.id))
    out.push({ kind: 'incident-close', attr: 'incident:' + i.number, title: `${name(i.valuableId, i.registerNumber)}: ${words(i.kind)} ready to close`, detail: `Reported by ${who(i.reportedBy)}. Close it, or write it off (that cannot be undone).`, href: incidentUrl(i.id), action: 'Close or write off', decide: ['Close it', 'Write it off'] });
  // Jobs: hand-overs and returns, custody, answers, inspections, cover, value.
  for (const i of v.issues) {
    const item = byId.get(i.valuableId), n = name(i.valuableId, i.registerNumber);
    if (i.status === 'authorised' && item?.custodian === me) out.push({ kind: 'handover', attr: 'handover:' + i.number, title: `Hand over ${n}`, detail: `For ${i.occasion}, out ${dueText(i.outAt)}. Weigh it in front of the priest.`, href: issueUrl(i.id), action: 'Hand over' });
    if (i.status === 'return_offered' && item?.custodian === me) out.push({ kind: 'receive', attr: 'receive:' + i.number, title: `Receive ${n} back`, detail: 'The priest is handing it back. Weigh it and put it in the strongroom.', href: issueUrl(i.id), action: 'Receive back', urgent: true });
    if (i.status === 'issued' && i.overdueAt && item?.custodian === me) out.push({ kind: 'overdue', attr: 'overdue:' + i.number, title: `${n} is late from the ritual`, detail: `It was due back ${dueText(i.dueBack)}. Call the priest.`, href: issueUrl(i.id), action: 'See the issue', urgent: true });
  }
  for (const x of v.items) if (x.status === 'awaiting_custody' && v.can.intake && x.recordedBy !== me)
    out.push({ kind: 'custody', attr: 'custody:' + (x.registerNumber ?? x.id), title: `Take ${x.description} into custody`, detail: `Recorded by ${who(x.recordedBy)}. Check it against the description, then put it in the strongroom.`, href: itemUrl(x.id), action: 'Take custody' });
  for (const d of v.discrepancies) if (d.status === 'open' && d.owner === me)
    out.push({ kind: 'discrepancy', attr: 'discrepancy:' + d.number, title: `${name(d.valuableId, d.registerNumber)}: ${words(d.kind)}`, detail: `Something did not match. Answer by ${d.dueDay}${d.escalation ? '; it has gone to ' + d.escalation : ''}.`, href: discrepancyUrl(d.id), action: 'Respond', urgent: !!d.escalation });
  for (const i of v.inspections) if (i.status === 'open' && i.inspector === me)
    out.push({ kind: 'inspection', attr: 'inspection:' + i.number, title: `Inspection ${i.number}`, detail: `${i.lines.filter(l => l.outcome).length} of ${i.lines.length} ornaments checked.`, href: inspectionUrl(i.id), action: 'Continue' });
  const live = v.items.filter(x => !unusable.includes(x.status));
  const due = live.filter(x => x.inspectionDue);
  if (v.can.inspect && due.length && !v.inspections.some(i => ['open', 'submitted'].includes(i.status)))
    out.push({ kind: 'inspect-due', attr: 'inspect-due', title: `${plural(due.length, 'ornament')} due for inspection`, detail: `Every ornament is checked at least every ${v.settings.inspectionIntervalDays} days.`, href: heritageHome + '/inspections/new', action: 'Start an inspection' });
  const unvalued = live.filter(x => x.status === 'in_custody' && !x.valuation && x.custodian !== me && x.recordedBy !== me);
  if (v.can.value && unvalued.length) out.push({ kind: 'value', attr: 'value', title: `${plural(unvalued.length, 'ornament')} waiting for a first value`, detail: 'Enter the value and what it is based on: an assay report, a market rate or an appraisal.', href: valuationUrl, action: 'Value them' });
  const reval = live.filter(x => x.revaluationDue && !x.pendingRevaluation && x.custodian !== me && x.recordedBy !== me);
  if (v.can.value && reval.length) out.push({ kind: 'revalue', attr: 'revalue', title: `${plural(reval.length, 'ornament')} due for a new value`, detail: `Values are checked at least every ${v.settings.revaluationIntervalMonths} months.`, href: valuationUrl, action: 'Revalue them' });
  for (const c of v.coverages) if (c.status === 'approved' && v.can.insure) out.push({ kind: 'bind', attr: 'bind:' + c.number, title: `Bind insurance cover with ${c.insurerName}`, detail: 'Approved. Binding records the policy reference from the insurer.', href: coverageUrl(c.id), action: 'Bind' });
  const bare = live.filter(x => x.valuation && ['uninsured', 'expired', 'renewal_due'].includes(v.insurance[x.id]?.state ?? ''));
  if (v.can.insure && bare.length) out.push({ kind: 'cover-needed', attr: 'cover-needed', title: `${plural(bare.length, 'ornament')} without cover or with cover ending`, detail: 'Propose cover, or a renewal. A different person approves it.', href: insuranceUrl, action: 'See cover' });
  for (const i of v.incidents) if (i.open && !pending.has(i.id) && byId.get(i.valuableId)?.custodian === me)
    out.push({ kind: 'incident', attr: 'incident-open:' + i.number, title: `${name(i.valuableId, i.registerNumber)}: ${words(i.kind)} report is open`, detail: i.kind === 'damage' ? 'Record the repair when it is done.' : 'Record it if it is found.', href: incidentUrl(i.id), action: 'Open the report' });
  return out.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}
// What this person asked for and is waiting on someone else to decide: the same items from the asker's side, with the named approver and phone.
export function waitingOn(v: HeritageView, dir?: Directory): [string, string][] {
  const me = v.personId, out: [string, string][] = [];
  const byId = new Map(v.items.map(x => [x.id, x]));
  const name = (id: string, fallback: string) => byId.get(id)?.description ?? fallback;
  for (const i of v.issues) if (i.status === 'requested' && i.requestedBy === me) {
    const big = (byId.get(i.valuableId)?.valuation?.valueMinor ?? 0) >= v.settings.issueValueLimitRupees * 100;
    out.push([`${name(i.valuableId, i.registerNumber)} for ${i.occasion}`, `Waiting for ${big ? approverWords(dir, ['executive-officer'], [me]) : authorisers(dir, [me, i.recipient, byId.get(i.valuableId)?.custodian])} to authorise it${big ? ' (the value is above the limit, so the EO decides)' : ''}.`]);
  }
  for (const x of v.items) { const p = x.pendingRevaluation ? x.valuations?.findLast(y => y.status === 'pending') : undefined; if (p?.by === me) out.push([`New value for ${x.description}: ${money(p.valueMinor)}`, `Waiting for ${approvers(dir, [me, x.custodian, x.recordedBy])} to approve it.`]); }
  for (const c of v.coverages) if (c.status === 'proposed' && c.proposedBy === me) out.push([`Cover with ${c.insurerName}: ${money(c.sumInsuredMinor)}`, `Waiting for ${approvers(dir, [me])} to approve it.`]);
  for (const d of v.discrepancies) if (d.status === 'responded' && d.response?.by === me) out.push([`${name(d.valuableId, d.registerNumber)}: ${words(d.kind)}`, `Waiting for ${approvers(dir, [me, d.owner])} to close it.`]);
  for (const i of v.inspections) if (i.status === 'submitted' && i.inspector === me) out.push([`Inspection ${i.number}`, `Waiting for ${authorisers(dir, [me])} to countersign it.`]);
  return out;
}
const todoRow = (t: Todo) => job(t.title, t.detail, t.decide ? `<span class="am-two-btn">${dark(t.decide[0], t.href)}${btn(t.decide[1], t.href)}</span>` : t.urgent ? dark(t.action, t.href) : btn(t.action, t.href), `data-wait="${e(t.kind)}" data-heritage-work="${e(t.attr)}"${t.urgent ? ' data-urgent' : ''}${t.decide ? ' data-decide' : ''}`);
// A line that is not a button: a title, a sentence that may hold names and phones (already escaped), and something short on the right.
export const note = (title: string, html: string, right = '') => `<div class="pa-job"><div><b>${e(title)}</b><span>${html}</span></div><div>${right}</div></div>`;

// ---- Who does what, as named people ----
const personTile = (name: string, what: string, role: string, phone?: string) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(name))}</span><div><b>${e(name)}</b><small>${e(what)}</small>${phone ? `<small><a href="${e(phoneHref(phone))}">☎ ${e(phoneText(phone))}</a></small>` : ''}</div></div>`;
export function whoDoesWhat(dir: Directory | undefined) {
  const seen = new Set<string>(), cards: string[] = [];
  const add = (role: string, what: string, max = 3) => { for (const p of (dir?.people[role] ?? []).slice(0, max)) { const id = p.personId ?? p.login ?? p.name; if (seen.has(id) || p.you) continue; seen.add(id); cards.push(personTile(p.name, what, role, p.phone)); } };
  add('heritage-administrator', 'Heritage administrator: records ornaments, sets up the module, gives work to the others');
  add('executive-officer', 'EO: authorises ritual issues and approves new values, cover, closures and write-offs; decides the large ones', 1);
  if (!dir?.eoFinal) { add('appointed-administrator', 'Authorises ritual issues and countersigns inspections', 2); add('finance-approver', 'Approves new values, discrepancies and closures', 2); }
  add('asset-custodian', 'Custodian: takes ornaments into custody, hands them over and receives them back', 3);
  add('asset-valuer', 'Valuer: values ornaments and inspects the register', 2);
  add('accountant', 'Accountant: proposes and binds insurance cover', 2);
  add('ritual-worker', 'Priest: receives an ornament for a ritual and hands it back', 4);
  return cards.length ? `<div class="am-people">${cards.join('')}</div>` : '<p class="pa-none">Nobody is on the roster for jewellery and heritage yet.</p>';
}

// ---- Out for rituals now ----
export const outStates = ['handed_over', 'issued', 'return_offered'];
export function outCard(v: HeritageView, dir?: Directory) {
  const byId = new Map(v.items.map(x => [x.id, x]));
  const out = v.issues.filter(i => outStates.includes(i.status));
  const rows = out.map(i => `<tr${i.overdueAt ? ' data-urgent' : ''}><td><a class="am-name" href="${e(issueUrl(i.id))}"><b>${e(byId.get(i.valuableId)?.description ?? i.registerNumber)}</b></a><br><small>${e(i.occasion)} · ${e(issueWords[i.status] ?? '')}</small></td>` +
    `<td>${e(dueText(i.dueBack))}${i.overdueAt ? ' ' + chip('Overdue', 'danger') : ''}</td><td><small>${whoLine(dir, i.recipient, '')}</small></td><td>${btn('Open', issueUrl(i.id))}</td></tr>`).join('');
  return card('Out for rituals now', rows ? `<table class="am-plain" data-heritage-out="${out.length}"><thead><tr><th>Ornament</th><th>Back by</th><th>Priest</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="pa-none" data-heritage-out="0">Nothing is out for a ritual right now.</p>', 'data-pa="out"');
}

// ---- Today (decisions and the module at a glance) and My work (the same list for the people who do the work) ----
export function tilesOf(v: HeritageView) {
  const live = v.items.filter(x => !unusable.includes(x.status));
  const out = v.issues.filter(i => outStates.includes(i.status)), late = out.filter(i => i.overdueAt).length;
  const bare = live.filter(x => ['uninsured', 'expired'].includes(v.insurance[x.id]?.state ?? '')).length;
  const problems = v.discrepancies.filter(d => d.status !== 'closed').length + v.incidents.filter(i => i.open).length;
  const todo = v.pendingDecisions.length;
  return `<div class="pa-tiles" data-pa="tiles">${tile('Ornaments', live.length, `${live.filter(x => !x.valuation).length} not valued`, registerUrl)}${tile('Out for rituals', out.length, late ? `${late} overdue` : 'none late', ritualsUrl)}` +
    `${tile('Without cover', bare, bare ? 'need cover' : 'all covered', insuranceUrl)}${tile('Open problems', problems, problems ? 'discrepancies and reports' : 'none open', incidentsUrl)}${tile('Decisions', todo, todo ? 'waiting for you' : 'none waiting', heritageHome)}</div>`;
}
export function todayPage(v: HeritageView, dir: Directory | undefined, board = true) {
  const items = todoItems(v, dir), decisions = items.filter(i => i.decide), jobs = items.filter(i => !i.decide);
  const mine = waitingOn(v, dir);
  const asked = [...new Set(decisions.map(d => /^(?:Asked|Proposed|Answered|Reported) by ([^.;,]+?)[.;,]/.exec(d.detail)?.[1]).filter((n): n is string => !!n && !n.startsWith('a colleague')))].map(firstName);
  const lead = decisions.length ? `Each needs a short note on its own page. ${asked.length ? asked.join(' and ') + ' asked, so' : 'You were not the one who asked, so'} the decision is yours.` : 'Nothing is waiting for your decision.';
  const first = card(decisions.length ? 'Decisions for you' : board ? 'Do these first' : 'Your work today', (decisions.length ? `<p class="pa-lead">${e(lead)}</p>` : '') +
    (items.length ? [...decisions, ...jobs].map(todoRow).join('') : `<p class="pa-none" data-heritage-today="0">${v.can.requestIssue ? 'Nothing waits on you. To give an ornament for a ritual, open it from the ritual page.' : 'Nothing waits on you right now.'}</p>`), `data-pa="first" data-heritage-today="${items.length}"`);
  const waiting = mine.length ? card('Waiting for someone else', mine.map(([t, d]) => note(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
  const module = v.moduleState === 'active' ? '' : card('', `<p class="note" data-heritage-module="${e(v.moduleState)}">Jewellery and heritage is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: the register can be read, but nothing can be recorded until the Ministry activates the module.</p>`);
  const buttons = `<p class="pa-actions">${v.can.intake ? btn('Record a new ornament', newOrnamentUrl, true, 'data-new-intake') : ''}${btn('All ornaments', registerUrl)}${btn('Messages', heritageHome + '/notifications', false, 'data-heritage-inbox')}</p>`;
  const lines = board ? `${decisions.length ? 'The decisions above wait for you.' : 'You decide what the others send up.'} Custodians hand ornaments over and take them back; the valuer values and inspects; the accountant keeps them insured.`
    : 'These are the things that wait on you. When you finish one, it leaves the list.';
  const who = card('Who does what in jewellery and heritage', `<p class="pa-lead">${e(lines)}</p>` + whoDoesWhat(dir), 'data-pa="who"');
  return `<div class="pa-page" data-am-page="heritage-today" data-heritage-board>${module}${first}${waiting}${tilesOf(v)}${outCard(v, dir)}<div class="pa-two">${card('Start something', buttons + '<p class="pa-lead">Each of these opens its own short page.</p>' + jobLinks(), 'data-pa="jobs"')}${who}</div></div>`;
}
// The short pages of the module as plain buttons.
export function jobLinks() {
  return `<p class="pa-actions">${btn('Valuation', valuationUrl)}${btn('Rituals', ritualsUrl)}${btn('Inspections', inspectionsUrl)}${btn('Insurance', insuranceUrl)}${btn('Problems', incidentsUrl)}${btn('Precious gifts', heritageHome + '/gifts')}${btn('Restoration', heritageHome + '/restorations')}${btn('Holds and custody', heritageHome + '/custody')}${btn('History and records', historyUrl)}</p>`;
}
// The priest's page: only the ornaments given to them, each with its one button.
export function priestPage(v: HeritageView, dir: Directory | undefined) {
  const byId = new Map(v.items.map(x => [x.id, x]));
  const live = v.issues.filter(i => !['returned', 'cancelled', 'rejected'].includes(i.status));
  const rows = live.map(i => job(byId.get(i.valuableId)?.description ?? `Ornament for ${i.occasion}`, `${issueWords[i.status] ?? words(i.status)} · ${i.registerNumber} · back by ${dueText(i.dueBack)}${i.overdueAt ? ' · overdue' : ''}`,
    btn(i.status === 'handed_over' ? 'Confirm I have it' : i.status === 'issued' ? 'Hand it back' : 'See progress', issueUrl(i.id), i.status === 'handed_over'), `data-heritage-work="mine:${e(i.number)}"${i.overdueAt ? ' data-urgent' : ''}`));
  const list = card('Ornaments with you', rows.length ? rows.join('') : '<p class="pa-none" data-heritage-today="0">Nothing is issued to you right now. When the custodian hands you an ornament for a ritual, it shows here.</p>', `data-pa="first" data-heritage-today="${rows.length}"`);
  const hint = card('', '<p class="note hx-hint" data-heritage-recipient-only>Confirm each ornament when the custodian gives it to you. After the ritual, give it back to the custodian in person and press Hand it back.</p>');
  const done = v.issues.filter(i => ['returned', 'cancelled', 'rejected'].includes(i.status));
  const history = done.length ? card('Earlier issues to you', done.map(i => note(byId.get(i.valuableId)?.description ?? i.number, `${e(i.occasion)} · ${e(issueWords[i.status] ?? '')}`, `<a href="${e(issueUrl(i.id))}">Open</a>`)).join(''), 'data-pa="history"') : '';
  void dir;
  return `<div class="pa-page" data-am-page="heritage-priest">${list}${hint}${history}</div>`;
}
export const none = (text: string) => `<p class="pa-none">${e(text)}</p>`;
