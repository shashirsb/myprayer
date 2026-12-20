// Government oversight (module 18) in the E-tickets and Donations look: the Today board of the temple and of the Ministry officer, and the pieces every page of
// the module shares. Presentation only: every button opens a full page that holds the same form, and every form posts the same fields to the same endpoints
// (src/oversight-flags.ts, -views.ts, -exports.ts and -packs.ts authorize, scope and decide everything). Nothing here decides.
//
// Approvals: whoever may decide an item (the Executive Officer for a red flag of the temple; the officer who holds the power for an answer, a closure, an
// export, a pack or a rule) sees the decision on this page, on the item's own page and in the bell. The same reader feeds the bell (src/workload.ts), so the
// page, the item and the bell always agree on who must decide what. The person who asked never decides their own request: they see who it is waiting for, by name.
import { AccessError } from './access.ts';
import { drawer as basicDrawer, escapeHtml } from './drawer.ts';
import type { PanelOptions } from './drawer.ts';
import { districtName } from './district-name.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { chip } from './layout.ts';
import { roleLabel } from './module-milestones.ts';
import { btn, card, dark, job, plural, tile } from './amenities-board.ts';
import { exportApproverRoles, exportRequesterRoles, flagTitle, inspectorRoles, niceDay, officerRoles, closerRoles } from './oversight-path.ts';
import type { People, Person } from './oversight-path.ts';
import { flagUrl, ministryDisclosureUrl, ministryExportUrl, ministryExportsUrl, ministryFlagUrl, ministryFlagsUrl, ministryOversightRuleUrl, ministryOversightUrl, ministryPackUrl, ministryPacksUrl,
  ministryVisitUrl, ministryVisitsUrl, oversightInboxUrl, oversightUrl, templeFlagsUrl } from './oversight-urls.ts';

const e = escapeHtml;
export { btn, card, dark, job, plural, tile };
// Every page of this module is a full page of white cards (the E-tickets and Donations look): a titled block is a card, never a tab or a drawer.
export const section = (title: string, body: string, options?: { id?: string }) => card(title, body, options?.id ? `id="${e(options.id)}"` : '');
const backLabels: [RegExp, string][] = [[/^\/temple\/oversight$/, 'Government oversight'], [/^\/ministry\/oversight$/, 'Government oversight'], [/^\/ministry\/oversight\/flags/, 'Red flags'], [/^\/ministry\/oversight\/visits$/, 'Follow-up visits'],
  [/^\/ministry\/oversight\/exports$/, 'Evidence exports'], [/^\/ministry\/oversight\/packs/, 'Packs and disclosures'], [/^\/ministry\/oversight\/rules/, 'Rules OV-1 to OV-10'], [/^\/temple\/oversight\/flags$/, 'Red flags'], [/^\/ministry$/, 'Government oversight']];
export const drawer = (o: PanelOptions) => basicDrawer({ ...o, back: o.back ?? o.close, backLabel: o.backLabel ?? backLabels.find(([r]) => r.test(o.close))?.[1] ?? 'Back',
  body: /^<section class="eticket-path/.test(o.body.trim()) ? `<div class="pa-page" data-am-page="oversight-page">${o.body}</div>` : `<div class="pa-page" data-am-page="oversight-page">${/class="pa-card/.test(o.body) ? o.body : card('', o.body)}</div>` });

type H = Pick<HospitalityServices, 'oversightViews' | 'oversightExports' | 'oversightPacks' | 'rules' | 'oversight'>;
type Any = Record<string, any>;
export type TempleBoard = Awaited<ReturnType<H['oversightViews']['board']>>;
export type MinistryDash = Awaited<ReturnType<H['oversightViews']['dashboard']>>;
export type Modules = Awaited<ReturnType<H['oversightViews']['modules']>>;
const optional = async <T>(run: () => Promise<T>): Promise<T | null> => { try { return await run(); } catch (error) { if (error instanceof AccessError) return null; throw error; } };

// ---- What the person's assignment lets them do in this module (the services check it again on every read and action). ----
export type Perm = { read: boolean; act: boolean; close: boolean; inspect: boolean; exportRequest: boolean; exportApprove: boolean; registry: boolean };
export const permsOf = (permissions: string[]): Perm => { const has = (p: string) => permissions.includes(p);
  return { read: has('oversight.state.read') || has('oversight.jurisdiction.read'), act: has('oversight.flag.act'), close: has('oversight.flag.close'), inspect: has('inspection.record'),
    exportRequest: has('oversight.export.request'), exportApprove: has('oversight.export.approve'), registry: has('registry.propose') || has('registry.approve') }; };

// ---- The people who act here, by name ----
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const phoneText = (phone: string) => phone.replace(/^(\+91)?(\d{5})(\d{5})$/, '$2 $3');
const firstOf = (roles: string[], people: People, me?: string): Person | undefined => { for (const r of roles) { const p = (people[r] ?? []).find(x => !x.you && x.personId !== me) ?? (people[r] ?? [])[0]; if (p) return p; } return undefined; };
// "Girish Bhat (District Commissioner)" for the first holder of the first role that has one; the role alone when nobody is on the roster.
export function whoIs(roles: string[], people: People, me?: string) {
  const p = firstOf(roles, people, me), role = roles.find(r => (people[r] ?? []).includes(p!)) ?? roles[0] ?? 'executive-officer';
  return p ? `${p.name} (${roleLabel(role)})` : roleLabel(role).toLowerCase().startsWith('the ') ? roleLabel(role) : 'the ' + roleLabel(role);
}
const names = (roles: string[], people: People, me?: string, max = 2) => { const out = [...new Set(roles.flatMap(r => (people[r] ?? []).filter(p => !p.you && p.personId !== me).map(p => p.name)))].slice(0, max); return out; };
const byLogin = (people: People, login: string) => { for (const [role, list] of Object.entries(people)) { const p = list.find(x => x.login === login || x.personId === login); if (p) return { p, role }; } return null; };
export const askerName = (people: People, login: string) => byLogin(people, login)?.p.name ?? 'a colleague';
// "Name, what they do · number" cards for the people of the module, each person once.
const personTile = (p: Person, what: string, role: string) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(p.name))}</span><div><b>${e(p.name)}${p.you ? ' (you)' : ''}</b><small>${e(what)}${p.phone ? ' · ' + e(phoneText(p.phone)) : ''}</small></div></div>`;
export function whoDoesWhat(people: People, jobs: [string[], string][], limit = 2) {
  const seen = new Set<string>(), cards: string[] = [];
  for (const [roles, what] of jobs) for (const role of roles) for (const p of (people[role] ?? []).slice(0, limit)) {
    const id = p.personId ?? p.login ?? p.name;
    if (seen.has(id)) continue;
    seen.add(id); cards.push(personTile(p, what, role));
  }
  return cards.length ? `<div class="am-people">${cards.slice(0, 9).join('')}</div>` : '<p class="pa-none">Nobody is on the roster for oversight yet.</p>';
}

// ---- What waits for this person ----
export type Todo = { kind: string; title: string; detail: string; href: string; action: string; urgent?: boolean; decide?: [string, string] };
export type Work = { decisions: Todo[]; jobs: Todo[]; waiting: [string, string][] };
export const todoRow = (t: Todo) => job(t.title, t.detail, t.decide ? `<span class="am-two-btn">${dark(t.decide[0], t.href)}${btn(t.decide[1], t.href)}</span>` : t.urgent ? dark(t.action, t.href) : btn(t.action, t.href), `data-wait="${e(t.kind)}"${t.urgent ? ' data-urgent' : ''}${t.decide ? ' data-decide' : ''}`);

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple
type Row = TempleBoard['flags'][number];
const summaryOf = (r: Row) => [r.number, r.subject?.number ? 'Record ' + r.subject.number : '', r.severity === 'high' ? 'Serious' : ''].filter(Boolean).join(' · ');
// The Executive Officer answers each flag and reports each corrective step; readers of the board see the same list without a decision.
export function templeOversightWork(v: TempleBoard, people: People): Work {
  const out: Work = { decisions: [], jobs: [], waiting: [] }, can = v.can.respond;
  const officers = whoIs(officerRoles(0), people), eo = whoIs(['executive-officer'], people, v.personId);
  const open = v.flags.filter(r => r.status === 'open').sort((x, y) => x.responseDueOn.localeCompare(y.responseDueOn));
  for (const r of open) {
    const text = `${summaryOf(r)}${summaryOf(r) ? ' · ' : ''}${r.overdueResponse ? 'was due ' : 'due by '}${niceDay(r.responseDueOn)}. Your answer goes to ${officers}.`;
    if (can) out.decisions.push({ kind: 'answer', title: `Answer: ${flagTitle(r.kind)}`, detail: text, href: flagUrl(r.id), action: 'Answer this flag', urgent: r.overdueResponse });
    else out.waiting.push([flagTitle(r.kind), `Waiting for ${eo} to answer, ${r.overdueResponse ? 'was due ' : 'due by '}${niceDay(r.responseDueOn)}.`]);
  }
  for (const r of v.flags.filter(x => x.status === 'responded' && x.steps.open > 0)) {
    if (can) out.jobs.push({ kind: 'steps', title: `Report the corrective steps: ${flagTitle(r.kind)}`, detail: `${plural(r.steps.open, 'step')} to report${r.steps.overdue ? `, ${r.steps.overdue} overdue` : ''}. Do each one, then say what was done.`, href: flagUrl(r.id), action: 'Report steps', urgent: r.steps.overdue > 0 });
    else out.waiting.push([flagTitle(r.kind), `${plural(r.steps.open, 'corrective step')} still to do. ${eo} reports them.`]);
  }
  if (v.module === 'active') for (const r of v.flags.filter(x => x.status === 'responded' && x.steps.open === 0))
    out.waiting.push([flagTitle(r.kind), r.steps.total ? `Answered · ${r.steps.verified} of ${r.steps.total} steps verified. With ${officers}.` : `Answered. ${officers} is checking it.`]);
  return out;
}
export function templeToday(v: TempleBoard, name: string, people: People, unread = 0) {
  const w = templeOversightWork(v, people), can = v.can.respond;
  const alert = v.module === 'active' ? '' : `<p class="note" data-oversight-module="${e(v.module)}">Government oversight is <strong>${e(v.module.replace('_', ' '))}</strong> for this temple; flags are not raised until the Ministry activates it.</p>`;
  const officers = whoIs(officerRoles(0), people);
  const lead = w.decisions.length ? `The Ministry raised ${plural(w.decisions.length, 'red flag')} about ${name} that wait for your answer. An unanswered flag goes up to the district officers, then the state officers.`
    : can ? 'Nothing is waiting for your answer.' : 'The Executive Officer answers the red flags. You can follow each one here.';
  const items = [...w.decisions, ...w.jobs];
  const first = card(w.decisions.length ? 'Decisions for you' : can ? 'Do these first' : 'Red flags', `<p class="pa-lead">${e(lead)}</p>` +
    (items.length ? items.map(todoRow).join('') : `<p class="pa-none" data-oversight-waiting="0">${v.counts.live ? `Nothing for you to do now. ${e(officers)} is checking your answers.` : 'No red flags. Nothing to do.'}</p>`) +
    (unread ? job(plural(unread, 'new notification'), 'Flags raised, answers sent back and visits booked.', btn('Open notifications', oversightInboxUrl), 'data-wait="notifications"') : ''), `data-pa="first" data-board-needs="${items.length}" data-oversight-waiting="${items.length}"`);
  const waiting = w.waiting.length ? card(can ? 'With the Ministry' : 'Waiting for the Executive Officer', w.waiting.map(([t, d]) => job(t, d, chip(can ? 'Not yours to decide' : 'Not yours to answer', 'neutral'))).join(''), 'data-pa="mine"') : '';
  const tiles = `<div class="pa-tiles" data-pa="tiles"><div hidden data-oversight-counts></div>${tile('Live flags', v.counts.live, `${v.counts.responded} answered`, templeFlagsUrl + '#red-flags')}${tile('Awaiting your answer', v.counts.open, v.counts.open ? 'answer by the due day' : 'none waiting', templeFlagsUrl + '#red-flags')}` +
    `${tile('Overdue answers', v.counts.overdueResponse, v.counts.overdueResponse ? 'past the due day' : 'none late', templeFlagsUrl + '#red-flags')}${tile('Closed flags', v.counts.closed, `${v.remediation.open} steps open`, templeFlagsUrl + '#red-flags')}</div>`;
  const buttons = `<p class="pa-actions">${btn('All red flags', templeFlagsUrl, true, 'data-open-flags')}${btn('Notifications', oversightInboxUrl, false, 'data-oversight-inbox')}</p>`;
  const who = card('Who does what in oversight', `<p class="pa-lead">${e(`The Executive Officer answers each flag and does the corrective steps. ${officers} checks the answers and closes the flags. An inspector checks the work on site.`)}</p>` +
    whoDoesWhat(people, [[['executive-officer'], 'EO: answers red flags and reports corrective steps'], [officerRoles(0), 'District officer: checks answers, sets steps, books visits'], [closerRoles(0), 'Closes the flag once the work is verified'], [inspectorRoles(), 'Inspector: checks the work on site']]), 'data-pa="who"');
  return `<div class="pa-page" data-am-page="oversight-today" data-oversight-board>${alert}${first}${waiting}${tiles}${buttons}${who}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry
const district = (d: string | undefined | null) => d ? districtName(d) : '';
// Every decision and job of the Ministry officer. One reader for the Today page and the bell.
export async function ministryOversightWork(h: H, session: string, perm: Perm, people: People, dash: MinistryDash | null, mods: Modules | null, only?: 'bell'): Promise<Work> {
  const out: Work = { decisions: [], jobs: [], waiting: [] };
  const me = (dash as Any | null)?.personId as string | undefined;
  void only;
  const eoOf = (r: Any) => whoIs(['executive-officer'], people);
  // Red flags: answers to check, flags ready to close, steps to verify, answers overdue.
  if (perm.read) {
    const list = await optional(() => h.oversightViews.list(session, { status: 'live' }));
    for (const r of (list?.flags ?? []) as Row[]) {
      const where = `${r.templeName}${r.level ? ' · ' + (r.levelLabel ?? '') : ''}`;
      const ready = r.status === 'responded' && r.steps.total > 0 && r.steps.verified === r.steps.total;
      if (r.status === 'responded' && perm.close && ready) out.decisions.push({ kind: 'close', title: `Close the flag: ${flagTitle(r.kind)}`, detail: `${where}. Every corrective step is verified. Close it as resolved, or dismiss it as not a problem.`, href: ministryFlagUrl(r.id), action: 'Close the flag', decide: ['Close the flag', 'Open it'] });
      else if (r.status === 'responded' && perm.act && r.steps.reported > 0 && r.steps.open === 0) out.jobs.push({ kind: 'visit', title: `Book a visit to check the steps: ${flagTitle(r.kind)}`, detail: `${where}. The temple says ${plural(r.steps.reported, 'step')} ${r.steps.reported === 1 ? 'is' : 'are'} done. An inspector checks them on site.`, href: ministryFlagUrl(r.id), action: 'Open the flag' });
      else if (r.status === 'responded' && perm.act && !r.steps.total) out.decisions.push({ kind: 'check', title: `Check the answer: ${flagTitle(r.kind)}`, detail: `${where}. ${eoOf(r)} answered. Accept it, send it back with what is missing, or set corrective steps.`, href: ministryFlagUrl(r.id), action: 'Check the answer', decide: ['Accept the answer', 'Send back'] });
      else if (r.status === 'responded' && perm.act && r.steps.open > 0) out.jobs.push({ kind: 'steps', title: `Corrective steps in progress: ${flagTitle(r.kind)}`, detail: `${where}. ${plural(r.steps.open, 'step')} still to do${r.steps.overdue ? `, ${r.steps.overdue} overdue` : ''}. Call ${eoOf(r)} if a step is late.`, href: ministryFlagUrl(r.id), action: 'Open the flag', urgent: r.steps.overdue > 0 });
      if (r.status === 'open' && r.overdueResponse && perm.act) out.jobs.push({ kind: 'overdue', title: `Answer overdue: ${flagTitle(r.kind)}`, detail: `${where}. Was due ${niceDay(r.responseDueOn)}. Call ${eoOf(r)}, or raise the flag to the next level.`, href: ministryFlagUrl(r.id), action: 'Open the flag', urgent: true });
    }
  }
  // Evidence exports: decide the ones others asked for; follow your own.
  if (perm.exportApprove || perm.exportRequest) {
    const x = await optional(() => h.oversightExports.list(session));
    const approvers = whoIs(exportApproverRoles(), people, me);
    if (x) {
      for (const r of x.awaiting as Any[]) out.decisions.push({ kind: 'export', title: `Evidence export ${r.number}`, detail: `${askerName(people, r.requestedBy)} asks for ${r.exportKind === 'flags' ? 'red flags' : r.exportKind} of ${district(r.scopeJurisdiction)}. Read the purpose, then approve it or reject it. Only the one who asked can download it.`, href: ministryExportUrl(r.id), action: 'Decide the export', decide: ['Approve', 'Reject'] });
      for (const r of (x.mine as Any[]).filter(m => m.status === 'requested')) out.waiting.push([`Evidence export ${r.number}`, `Waiting for ${approvers} to approve it.`]);
      for (const r of (x.mine as Any[]).filter(m => m.status === 'approved' || m.status === 'generated')) out.jobs.push({ kind: 'download', title: `Download evidence export ${r.number}`, detail: `Approved. Download the file before it expires${r.expiresAt ? ' on ' + niceDay(r.expiresAt) : ''}.`, href: ministryExportUrl(r.id), action: 'Open the export' });
    }
  }
  // Monthly packs and disclosures; the privileged access review.
  if (perm.read || perm.exportApprove || perm.exportRequest) {
    const p = await optional(() => h.oversightPacks.overview(session));
    if (p) {
      for (const x of (p.packs as Any[]).filter(r => r.status === 'prepared')) { const d = await optional(() => h.oversightPacks.pack(session, x.id)); if (d?.can.decide) out.decisions.push({ kind: 'pack', title: `Release the monthly pack ${x.number}`, detail: `${district(x.scopeJurisdiction)}, ${x.month}. Prepared by ${askerName(people, x.preparedBy)}. Check the figures, then release it or reject it.`, href: ministryPackUrl(x.id), action: 'Decide the pack', decide: ['Release', 'Reject'] }); }
      for (const x of (p.disclosures as Any[]).filter(r => r.status === 'drafted')) { const d = await optional(() => h.oversightPacks.disclosure(session, x.id)); if (d?.can.decide) out.decisions.push({ kind: 'disclosure', title: `Publish the disclosure ${x.number}`, detail: `${district(x.scopeJurisdiction)}, ${x.month}. Prepared by ${askerName(people, x.preparedBy)}. Publishing puts the counts on a public page.`, href: ministryDisclosureUrl(x.id), action: 'Decide the disclosure', decide: ['Publish', 'Reject'] }); }
      for (const r of (p.reviews as Any[]).filter(x => x.status === 'open')) { const n = (r.items as Any[]).filter(i => i.canDecide).length; if (n) out.decisions.push({ kind: 'access', title: `Privileged access review ${r.number}`, detail: `${district(r.scopeJurisdiction)}. ${plural(n, 'person')} to review: keep the access, or recommend removing it.`, href: ministryPacksUrl, action: 'Review access' }); }
      if (p.can.review && p.reviewDue) out.jobs.push({ kind: 'review-due', title: 'Privileged access review is due', detail: 'List everyone who can act on, close or export oversight records in the district, with how they used it.', href: ministryPacksUrl, action: 'Open packs and access' });
    }
  }
  // Rules OV-1 to OV-10: a version waits for a review, then for the department's decision.
  if (perm.registry || perm.read) {
    const rv = await optional(() => h.rules.overview(session, { jurisdiction: dash?.scope.jurisdiction ?? null, family: 'OV' }));
    if (rv) for (const r of rv.rules as Any[]) {
      const open = r.open as Any | undefined;
      if (open?.status === 'proposed' && rv.can.review && open.proposedBy !== rv.personId) out.decisions.push({ kind: 'rule-review', title: `Review rule ${r.id} version ${open.version}`, detail: `A proposal for rule ${r.id} waits for your review. Recommend it or reject it; a third person records the department’s decision.`, href: ministryOversightRuleUrl(r.id, rv.scope.jurisdiction), action: 'Review the rule', decide: ['Recommend', 'Reject'] });
      if (open?.status === 'reviewed' && rv.can.decide && open.proposedBy !== rv.personId && open.review?.by !== rv.personId) out.decisions.push({ kind: 'rule-decide', title: `Record the department’s decision on rule ${r.id}`, detail: `Version ${open.version} was reviewed. Enter only a decision the department has actually issued, with its order reference.`, href: ministryOversightRuleUrl(r.id, rv.scope.jurisdiction), action: 'Record the decision' });
    }
  }
  // Module switches asked for by another Ministry person.
  if (mods && mods.canDecide) for (const x of mods.rows as Any[]) { const ch = x.pendingChange; if (ch && ch.proposedBy !== mods.personId) out.decisions.push({ kind: 'module', title: `Government oversight at ${x.temple.name}`, detail: `${askerName(people, ch.proposedBy)} asks to change it from ${ch.from} to ${ch.to}. Approve it or reject it, with a reason.`, href: ministryOversightUrl, action: 'Decide', decide: ['Approve', 'Reject'] }); }
  if (mods && mods.canPropose) for (const x of mods.rows as Any[]) { const ch = x.pendingChange; if (ch && ch.proposedBy === mods.personId) out.waiting.push([`Government oversight at ${x.temple.name}`, `Waiting for a different Ministry person to approve ${ch.from} → ${ch.to}.`]); }
  // An inspector's own visits.
  if (perm.inspect) {
    const v = await optional(() => h.oversightViews.myVisits(session));
    for (const x of (v?.visits ?? []) as Any[]) if (x.status === 'scheduled') out.jobs.push({ kind: 'record-visit', title: `${x.due ? 'Record the visit' : 'Visit'}: ${x.templeName}`, detail: `On ${niceDay(x.scheduledOn)}. ${plural(x.steps, 'step')} to check on site, then record what you found.`, href: ministryVisitUrl(x.id), action: x.due ? 'Open and record' : 'Open', urgent: x.due });
  }
  return out;
}

type Dash = MinistryDash;
export function ministryToday(v: Dash | null, mods: Modules | null, w: Work, people: People, perm: Perm, scan: string, modulesCard: string, more: string) {
  const items = [...w.decisions, ...w.jobs];
  const lead = w.decisions.length ? `${plural(w.decisions.length, 'decision')} for you. Each one opens on its own page, with a short reason to write.` : v ? 'Nothing is waiting for your decision.' : 'The red-flag dashboard is for district and state officers. Use the buttons below for the parts of oversight your role has.';
  const first = card(w.decisions.length ? 'Decisions for you' : 'Do these first', `<p class="pa-lead">${e(lead)}</p>` +
    (items.length ? items.map(todoRow).join('') : '<p class="pa-none" data-needs-none data-oversight-waiting="0">Nothing needs an officer right now.</p>'), `data-pa="first" data-board-needs="${items.length}" data-oversight-waiting="${items.length}"`);
  const waiting = w.waiting.length ? card('Waiting for someone else', w.waiting.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
  const d = v?.totals;
  const tiles = v && d ? `<div class="pa-tiles" data-pa="tiles">${tile('Live flags', d.live, `${d.high} serious`, ministryFlagsUrl({ status: 'live' }))}${tile('Answered by temples', d.responded, d.responded ? 'to check' : 'none waiting', ministryFlagsUrl({ status: 'responded' }))}` +
    `${tile('Answers overdue', d.overdueResponses, d.overdueResponses ? 'past the due day' : 'none late', ministryFlagsUrl({ status: 'live', overdue: 'yes' }))}${tile('Raised above the temple', d.escalated, d.escalated ? 'went up' : 'none', ministryFlagsUrl({ status: 'live', escalated: 'yes' }))}</div>` : '';
  const buttons = `<p class="pa-actions">${btn('All red flags', ministryFlagsUrl(), true, 'data-oversight-all')}${btn('Follow-up visits', ministryVisitsUrl, false, 'data-oversight-visits-link')}${btn('Evidence exports', ministryExportsUrl, false, 'data-oversight-exports')}` +
    `${btn('Monthly packs and disclosures', ministryPacksUrl, false, 'data-oversight-packs')}${btn('Rules OV-1 to OV-10', ministryOversightUrl + '/rules', false, 'data-oversight-rules')}</p>`;
  const who = card('Who does what in oversight', `<p class="pa-lead">${e('The temple’s Executive Officer answers each red flag. District officers check the answers, set corrective steps and close the flags. Inspectors check the work on site.')}</p>` +
    whoDoesWhat(people, [[['executive-officer'], 'EO: answers red flags at the temple'], [officerRoles(0), 'Checks answers, sets steps, books visits'], [closerRoles(0), 'Closes flags once the work is verified'], [inspectorRoles(), 'Inspector: checks the work on site'], [exportApproverRoles(), 'Approves evidence exports and monthly packs'], [exportRequesterRoles(), 'Asks for evidence exports']]), 'data-pa="who"');
  return `<div class="pa-page" data-am-page="oversight-today" data-ministry-oversight>${first}${waiting}${tiles}${scan}${buttons}${modulesCard}${more}${who}</div>`;
}
