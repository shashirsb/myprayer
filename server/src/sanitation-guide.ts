// Cleanliness and sanitation, person-first presentation (UI only). Builds the "Your turn" cards, the people who act next (name, role,
// Call, Copy number), the desk step for cleaners, supervisors and crews, and the "Get cleaning started" path. Every form keeps posting to
// the same endpoint with the same fields (src/sanitation-pages.ts builds them); nothing here decides or authorizes anything: the
// services in src/sanitation.ts still check every read and action.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText } from './eticket-path.ts';
import type { Person } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';

const e = escapeHtml;
export type Holder = Person & { id?: string };
// Who works here, by role (from access.roleHolders) and by person id, plus the roles that hold each sanitation power at this temple.
export type SanitationPeople = {
  byRole: Record<string, Holder[]>; byId: Map<string, Holder & { role: string }>;
  roles: { configure: string[]; approve: string[]; schedule: string[]; inspect: string[]; clean: string[]; repair: string[]; accounts: string[]; payment: string[]; stock: string[]; officer: string[] };
};
const noRoles = { configure: [], approve: [], schedule: [], inspect: [], clean: [], repair: [], accounts: [], payment: [], stock: [], officer: [] };
export const noPeople: SanitationPeople = { byRole: {}, byId: new Map(), roles: noRoles };
export function sanitationPeople(byRole: Record<string, Holder[]>, roles: Partial<SanitationPeople['roles']> = {}): SanitationPeople {
  const byId = new Map<string, Holder & { role: string }>();
  // A person with many jobs is named by the cleaning job first (never "E-ticket administrator" on a cleaning page).
  const rank = (role: string) => { const i = ['executive-officer', 'sanitation-administrator', 'module-supervisor', 'accommodation-supervisor', 'housekeeper', 'works-contractor', 'accountant', 'finance-approver', 'storekeeper'].indexOf(role); return i < 0 ? 99 : i; };
  for (const [role, list] of Object.entries(byRole)) for (const p of list) if (p.id && rank(role) < rank(byId.get(p.id)?.role ?? '')) byId.set(p.id, { ...p, role });
  for (const [role, list] of Object.entries(byRole)) for (const p of list) if (p.id && !byId.has(p.id)) byId.set(p.id, { ...p, role });
  return { byRole, byId, roles: { ...noRoles, ...roles } };
}
// A person id as the person's name (the id stays available under "More details"); unknown ids are shown as they are.
export const nameOf = (d: SanitationPeople, id?: string | null) => id ? d.byId.get(id)?.name ?? id : '';
export const personOf = (d: SanitationPeople, id?: string | null) => id ? d.byId.get(id) : undefined;
// Holders of any of the roles, without the viewer and without anyone in `except` (people who may not act on this step).
export function holders(d: SanitationPeople, roles: string[], except: (string | undefined)[] = []) {
  const seen = new Set<string>();
  const out: (Holder & { role: string })[] = [];
  for (const role of roles) for (const p of d.byRole[role] ?? []) {
    const key = p.id ?? p.login ?? p.name;
    if (seen.has(key) || p.you || except.includes(p.id)) continue;
    seen.add(key); out.push({ ...p, role });
  }
  // When the viewer is the only holder, say so ("You") rather than "Nobody yet".
  if (!out.length) for (const role of roles) { const me = (d.byRole[role] ?? []).find(p => p.you && !except.includes(p.id)); if (me) return [{ ...me, name: me.name + ' (you)', role }]; }
  return out;
}
export function peopleCards(list: (Holder & { role: string })[], heading: string, emptyRole?: string) {
  const cards = list.slice(0, 3).map(p => personCard(p, p.role)).join('');
  const empty = emptyRole ? `<div class="person-card person-empty"><div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>Nobody yet</strong><small>${e(roleLabel(emptyRole))} · not on the roster</small></div></div></div>` : '';
  return cards || empty ? `<div class="path-who"><b>${e(heading)}</b><div class="person-grid">${cards || empty}</div></div>` : '';
}
export function helpLine(list: (Holder & { role: string })[], when: string) {
  const first = list[0];
  const call = first ? `Call ${e(first.name)} (${e(roleLabel(first.role))})${first.phone ? ` on <a href="tel:+91${e(first.phone.replace(/\D/g, '').slice(-10))}">${e(phoneText(first.phone))}</a>` : ''} ${e(when)}`
    : 'Nobody holds this role at the temple yet. Ask the Executive Officer who to call.';
  return `<details class="path-help"><summary>Need help?</summary><p>${call}</p><p>Say which area and which round you are calling about. There is no staff ticket desk yet; a phone call is the way.</p></details>`;
}
// The one card at the top of a sanitation screen: what this is, what to do now, who has it next.
export function turnCard(o: { eyebrow: string; tone?: 'now' | 'waiting' | 'done'; title: string; lead: string; act?: string; who?: string; wait?: string; help?: string; attr?: string }) {
  return `<section class="eticket-path san-turn" data-san-turn="${e(o.attr ?? o.tone ?? 'now')}"><div class="path-open" data-tone="${o.tone ?? 'now'}"><div class="path-head">` +
    `<span class="path-eyebrow">${e(o.eyebrow)}</span><h3>${e(o.title)}</h3><p>${o.lead}</p></div>${o.act ? `<div class="path-act">${o.act}</div>` : ''}` +
    `${o.who ?? ''}${o.wait ? `<p class="path-wait"><b>While you wait</b> ${o.wait}</p>` : ''}${o.help ?? ''}</div></section>`;
}
export const moreDetails = (body: string, label = 'More details') => body ? `<details class="path-more san-more"><summary>${e(label)}</summary><div class="path-more-body">${body}</div></details>` : '';

// 24-hour "HH:MM" as plain clock words ("6:00 am").
export function clockText(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  return `${(h % 12) || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}
export const istClock = (iso: string) => clockText(new Date(Date.parse(iso) + 19_800_000).toISOString().slice(11, 16));
export function dayText(day: string, today: string) {
  if (day === today) return 'today';
  const d = new Date(day + 'T00:00:00Z'), t = new Date(today + 'T00:00:00Z');
  const diff = Math.round((d.getTime() - t.getTime()) / 86_400_000);
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return d.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
}

// Plain words for a round's state, for the person looking at it.
type RoundLike = { status: string; overdue?: { kind: string } | null | false; day: string; start: string; dueAt: string; areaName: string; assignee?: { personId: string } };
export function roundWords(r: RoundLike) {
  if (r.overdue) return r.overdue.kind === 'completion' ? 'Running late: not cleaned yet' : r.overdue.kind === 'inspection' ? 'Running late: not inspected yet' : 'Running late: not rechecked yet';
  return ({ scheduled: 'Not cleaned yet', submitted: 'Cleaned, waiting for inspection', action_required: 'Failed items being fixed', reinspection_due: 'Fixed, waiting for a recheck',
    closed: 'Done and passed', reopened: 'Reopened, needs a fresh inspection', cancelled: 'Cancelled' } as Record<string, string>)[r.status] ?? r.status;
}

// The desk step for a sanitation role (cleaner, crew member, supervisor). Same data the sanitation page shows; null when nothing is waiting.
type DeskRound = RoundLike & { id: string; number: string; inspections?: { by: string }[]; submission?: { by: string } | null; previousAssignees?: unknown[] };
type DeskAction = { id: string; number: string; itemText: string; areaCode: string; roundId: string; status: string; dueAt: string; overdue?: boolean; owner: { personId: string } };
type DeskOverview = { mode: 'temple' | 'assigned'; today: string; personId: string; rounds: DeskRound[]; actions: DeskAction[]; areas: unknown[]; approvedChecklists: unknown[]; checklists: { status: string; draftedBy: string; title: string; id: string }[];
  can: { configure: boolean; approve: boolean; schedule: boolean; inspect: boolean; perform: boolean } };
export type DeskStep = { status: string; title: string; detail: string; action: string; href: string; waiting: boolean; module: string; personHeading?: string;
  person?: { name: string; role: string; phone?: string; phoneText?: string } };
const deskPerson = (p?: Holder & { role: string }) => p ? { name: p.name, role: roleLabel(p.role), phone: p.phone, phoneText: phoneText(p.phone) } : undefined;
export function sanitationDeskStep(v: DeskOverview, d: SanitationPeople, urls: { round: (id: string) => string; action: (id: string) => string; home: string }): DeskStep | null {
  const me = v.personId;
  const live = v.rounds.filter(r => r.status !== 'closed' && r.status !== 'cancelled');
  const inspectors = (cleaner?: string) => holders(d, d.roles.inspect, [cleaner]);
  const step = (s: Omit<DeskStep, 'module' | 'waiting'> & { waiting?: boolean }): DeskStep => ({ module: 'Cleaning rounds', waiting: false, ...s });
  // Cleaners and crews: a fix first (most overdue first), then a round to clean, then what waits on the supervisor.
  const placeOf = (a: DeskAction) => v.rounds.find(r => r.id === a.roundId)?.areaName ?? a.areaCode;
  const fixes = v.actions.filter(a => a.status === 'open' && a.owner.personId === me).sort((a, b) => Number(!!b.overdue) - Number(!!a.overdue) || a.dueAt.localeCompare(b.dueAt));
  if (fixes.length) {
    const a = fixes[0];
    return step({ status: a.overdue ? 'Do this first' : 'Fix this', title: 'Fix: ' + a.itemText, detail: `Found at ${placeOf(a)} during inspection. Fix it by ${dayText(new Date(Date.parse(a.dueAt) + 19_800_000).toISOString().slice(0, 10), v.today)} ${istClock(a.dueAt)}, then take a photo and mark it fixed.`,
      action: 'Open the fix', href: urls.action(a.id), person: deskPerson(inspectors()[0]), personHeading: 'Who rechecks it' });
  }
  const mineToClean = live.filter(r => r.assignee?.personId === me && r.status === 'scheduled').sort((a, b) => Number(!!b.overdue) - Number(!!a.overdue) || a.day.localeCompare(b.day) || a.start.localeCompare(b.start));
  if (mineToClean.length) {
    const r = mineToClean[0];
    return step({ status: r.overdue ? 'Running late' : 'Your next round', title: (r.overdue ? 'Clean now: ' : 'Clean ') + r.areaName,
      detail: `Starts ${dayText(r.day, v.today)} at ${clockText(r.start)}. Finish by ${istClock(r.dueAt)}.${mineToClean.length > 1 ? ` ${mineToClean.length - 1} more after this one.` : ''}`,
      action: 'Open this round', href: urls.round(r.id), person: deskPerson(inspectors(me)[0]), personHeading: 'Who checks it after you' });
  }
  if (v.mode === 'assigned') {
    const sent = live.find(r => r.assignee?.personId === me && (r.status === 'submitted' || r.status === 'reinspection_due' || r.status === 'reopened'));
    if (sent) return step({ status: 'With your supervisor', title: sent.areaName + ': waiting for inspection', detail: 'You have recorded this round. Nothing more to do unless a problem is found.',
      action: 'See the round', href: urls.round(sent.id), waiting: true, person: deskPerson(inspectors(me)[0]) });
    return null;
  }
  // Supervisors: inspections first (overdue first), then rechecks, then late rounds, then getting started.
  if (v.can.inspect) {
    const toInspect = live.filter(r => (r.status === 'submitted' || r.status === 'reopened') && r.submission?.by !== me).sort((a, b) => Number(!!b.overdue) - Number(!!a.overdue) || a.dueAt.localeCompare(b.dueAt));
    if (toInspect.length) {
      const r = toInspect[0];
      return step({ status: r.overdue ? 'Do this first' : 'Needs your inspection', title: 'Inspect ' + r.areaName, detail: `${nameOf(d, r.submission?.by ?? r.assignee?.personId)} has cleaned it. Check each item and pass or fail it.${toInspect.length > 1 ? ` ${toInspect.length - 1} more waiting.` : ''}`,
        action: 'Inspect now', href: urls.round(r.id), person: deskPerson(personOf(d, r.submission?.by ?? r.assignee?.personId)), personHeading: 'Who cleaned it' });
    }
    const recheck = live.find(r => r.status === 'reinspection_due');
    if (recheck) return step({ status: 'Needs your recheck', title: 'Recheck ' + recheck.areaName, detail: 'The failed items are marked fixed. Check them again to close the round.', action: 'Recheck now', href: urls.round(recheck.id) });
  }
  const late = live.filter(r => r.overdue && r.status === 'scheduled');
  if (late.length && v.can.schedule) {
    const r = late[0], cleaner = personOf(d, r.assignee?.personId);
    return step({ status: 'Running late', title: r.areaName + ' is not cleaned yet', detail: `It was due by ${istClock(r.dueAt)}.${cleaner ? ' Call ' + cleaner.name + ' or give the round to someone else.' : ' Give it to a cleaner.'}`,
      action: 'Open the round', href: urls.round(r.id), person: deskPerson(cleaner), personHeading: 'Who has it' });
  }
  const open = v.actions.filter(a => a.status === 'open');
  if (open.some(a => a.overdue) && v.can.schedule) {
    const a = open.find(x => x.overdue)!, owner = personOf(d, a.owner.personId);
    return step({ status: 'Fix running late', title: 'Fix not done: ' + a.itemText, detail: `At ${placeOf(a)}. It was due by ${istClock(a.dueAt)}.`, action: 'Open the fix', href: urls.action(a.id), person: deskPerson(owner), personHeading: 'Who has it' });
  }
  if ((v.can.schedule || v.can.configure) && (!v.approvedChecklists.length || !v.areas.length || !v.rounds.length)) {
    const pending = v.checklists.find(c => c.status === 'pending');
    const approver = holders(d, d.roles.approve, [pending?.draftedBy])[0];
    if (pending && !v.approvedChecklists.length) return step({ status: 'Waiting on approval', title: 'Checklist sent for approval', detail: `${approver ? approver.name : 'The approver'} approves “${pending.title}” before rounds can use it. Meanwhile you can add your areas.`,
      action: 'Get cleaning started', href: urls.home, waiting: true, person: deskPerson(approver) });
    return step({ status: 'Needs you to start', title: 'Get cleaning started', detail: !v.approvedChecklists.length ? 'Write the first cleaning checklist, then add your areas and schedule rounds.' : !v.areas.length ? 'Add the first cleaning area.' : 'Schedule the first cleaning round with a cleaner.',
      action: 'Get cleaning started', href: urls.home });
  }
  const today = live.filter(r => r.day === v.today && r.status === 'scheduled');
  if (today.length) return step({ status: 'Today', title: `${today.length} round${today.length === 1 ? '' : 's'} to be cleaned today`, detail: 'Nothing to inspect yet. You will see each round here as soon as it is cleaned.', action: 'See today’s rounds', href: urls.home + '#rounds' });
  return null;
}

// "Get cleaning started": the four setup stops on the sanitation page until the first round is scheduled, in the e-ticketing stepper style.
export type SetupStop = { n: number; title: string; state: 'done' | 'now' | 'waiting' | 'later'; detail: string; status?: string; who: (Holder & { role: string })[]; whoRole: string; act?: string; mine: boolean };
export function setupPath(stops: SetupStop[], more = '') {
  const current = stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops[stops.length - 1];
  const done = stops.filter(s => s.state === 'done').length, total = stops.length;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${done} of ${total} steps done">${stops.map(s => `<span data-mark="${s.state}"></span>`).join('')}</div>`;
  const items = stops.map(s => {
    const mark = s.state === 'done' ? '✓' : s.state === 'waiting' ? '◷' : String(s.n);
    const head = `<span class="path-mark" data-mark="${s.state}" aria-hidden="true">${mark}</span>`;
    if (s !== current) return `<li data-stop="setup-${s.n}:${s.state}">${head}<div class="path-row"><b>${e(s.title)}</b><small>${e(s.status ?? (s.who[0] ? s.who[0].name + ' · ' + roleLabel(s.who[0].role) : roleLabel(s.whoRole)))}</small></div></li>`;
    const eyebrow = s.state === 'waiting' ? 'Waiting on ' + (s.who[0]?.name ?? roleLabel(s.whoRole)) : s.mine ? 'Your turn' : 'Your team’s turn';
    const who = s.mine && s.state === 'now' ? '' : peopleCards(s.who, s.state === 'waiting' ? 'Who has this now' : 'Whose turn', s.who.length ? undefined : s.whoRole);
    return `<li class="path-now" data-stop="setup-${s.n}:${s.state}" aria-current="step">${head}<div class="path-open"><div class="path-head"><span class="path-eyebrow">${e(eyebrow)}</span><h3>${e(s.title)}</h3><p>${e(s.detail)}</p></div>` +
      `${who}${s.act ? `<div class="path-act">${s.act}</div>` : ''}${s.state === 'waiting' ? helpLine(s.who, 'if it has not moved by tomorrow.') : ''}</div></li>`;
  }).join('');
  return `<section class="eticket-path san-setup" data-san-setup="${current.n}:${current.state}"><header class="path-top"><div><span class="path-kicker">Get cleaning started</span>` +
    `<p class="path-lead">Step ${current.n} of ${total} · ${current.state === 'waiting' ? 'waiting on ' + e(current.who[0]?.name ?? roleLabel(current.whoRole)) : current.mine ? 'your turn' : 'your team’s turn'}</p></div><span class="path-count"><strong>${done}</strong>/${total} done</span></header>${bar}` +
    `<ol class="path-stops">${items}</ol>${more}</section>`;
}
