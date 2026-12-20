// Jewellery & Heritage, ritual issue and return as one guided path (the same stepper, person cards and "Need help?" as the "Open e-ticketing"
// path in src/eticket-path.ts). Presentation only: every form is built by src/heritage-pages.ts and posts to the same endpoint with the same
// fields as before, and every "who acts" rule here repeats a check that src/heritage.ts already makes. People are named from the roster
// (access.roleHolders, read-only); a person the roster cannot name is shown by role, never guessed.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import type { HeritageIssue, Valuable } from './funds-store.ts';
import { roleLabel } from './module-milestones.ts';

const e = escapeHtml;
// The temple roles whose holders appear on heritage screens (who records, holds, values, approves, asks, receives and insures).
export const heritageRoles = ['heritage-administrator', 'access-administrator', 'asset-custodian', 'asset-valuer', 'executive-officer', 'appointed-administrator', 'finance-approver', 'ritual-lead', 'ritual-worker', 'module-supervisor', 'accountant'];
// Who authorises a ritual issue (policy.approve) and who approves money decisions (adjustment.approve): at an EO-final temple the Executive
// Officer holds both; elsewhere the appointed administrator authorises and the finance approver approves (src/roles.ts templates).
export const authoriserRoles = (eoFinal?: boolean) => eoFinal ? ['executive-officer'] : ['appointed-administrator', 'executive-officer'];
export const approverRoles = (eoFinal?: boolean) => eoFinal ? ['executive-officer'] : ['finance-approver', 'executive-officer'];

export type Directory = { people: People; byLogin: Map<string, Person & { role: string }>; me: string; eoFinal?: boolean };
export function directory(people: People, me: string, eoFinal?: boolean): Directory {
  const byLogin = new Map<string, Person & { role: string }>();
  // Records name people by person id (usually the same as the sign-in name); index both.
  const add = (p: Person, role: string) => { for (const k of [p.personId, p.login]) if (k && !byLogin.has(k)) byLogin.set(k, { ...p, login: p.personId ?? p.login, role }); };
  for (const role of heritageRoles) for (const p of people[role] ?? []) add(p, role);
  for (const [role, list] of Object.entries(people)) for (const p of list) add(p, role);
  return { people, byLogin, me, eoFinal };
}
// A person's display name from the roster, or their sign-in name when the roster cannot name them.
export const nameOf = (dir: Directory | undefined, login?: string) => !login ? '' : login === dir?.me ? 'you' : dir?.byLogin.get(login)?.name ?? login;
// A named person as a card (name, role, Call and Copy number); unknown people show their sign-in name under the role.
export function personByLogin(dir: Directory | undefined, login: string | undefined, role: string, heading?: string) {
  const p = login ? dir?.byLogin.get(login) : undefined;
  if (p) return personCard({ ...p, you: login === dir?.me }, role, heading);
  if (!login) return roleEmptyCard(role, heading);
  return `<div class="person-card" data-person-role="${e(role)}">${heading ? `<b class="person-heading">${e(heading)}</b>` : ''}<div class="person-row"><span class="person-avatar" aria-hidden="true">${e(login.slice(0, 1).toUpperCase())}</span><div><strong>${e(login)}${login === dir?.me ? ' (you)' : ''}</strong><small>${e(roleLabel(role))}</small></div></div></div>`;
}
// Everyone who holds one of these roles, except the people named in `not` (the rules say the actor must differ from them).
export function holders(dir: Directory | undefined, roles: string[], not: (string | undefined)[] = []) {
  return roles.flatMap(role => (dir?.people[role] ?? []).map(p => ({ ...p, login: p.personId ?? p.login })).filter(p => !p.login || !not.includes(p.login)).map(p => ({ p, role })));
}
export function holderCards(dir: Directory | undefined, roles: string[], not: (string | undefined)[], heading: string) {
  const list = holders(dir, roles, not).slice(0, 2);
  return list.length ? list.map(({ p, role }) => personCard({ ...p, you: p.login === dir?.me }, role, heading)).join('') : roleEmptyCard(roles[0]!, heading);
}

const istTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export function dueText(iso: string, now = new Date()) {
  const ms = Date.parse(iso) - now.getTime();
  const h = Math.round(Math.abs(ms) / 3_600_000), m = Math.round(Math.abs(ms) / 60_000);
  const span = m < 60 ? `${m} min` : h < 48 ? `${h} hour${h === 1 ? '' : 's'}` : `${Math.round(h / 24)} days`;
  return `${istTime(iso)}${ms >= 0 ? ` (in ${span})` : ` (${span} late)`}`;
}
export const grams = (mg?: number) => mg === undefined ? '' : (mg / 1000).toFixed(3).replace(/\.?0+$/, '') + ' g';
// Plain words for an issue's state, from the point of view of the people around it.
export const issueWords: Record<string, string> = {
  requested: 'Waiting for authorisation', authorised: 'Ready to hand over', rejected: 'Refused', cancelled: 'Cancelled', handed_over: 'Handed over, priest to confirm',
  issued: 'With the priest', return_offered: 'Priest is handing it back', returned: 'Back in the strongroom', lost: 'Reported lost',
};
export const itemWords: Record<string, string> = {
  awaiting_custody: 'Waiting to be taken into custody', in_custody: 'In the strongroom', issued: 'Out for a ritual', transfer_pending: 'Transfer waiting', disposal_pending: 'Disposal waiting',
  lost: 'Reported lost', disposed: 'Disposed', written_off: 'Written off',
};

type StopState = 'done' | 'now' | 'waiting' | 'later' | 'stopped';
export type IssueStop = { id: 'ask' | 'authorise' | 'handover' | 'priest' | 'receive'; n: number; title: string; state: StopState; mine: boolean; status?: string;
  detail: string; cards: string; form?: string; wait?: string; heading: string };
export type IssueForms = { authorise?: string; handover?: string; acknowledge?: string; giveBack?: string; receive?: string; cancel?: string };

// The five stops of a ritual issue, from the issue record and the item. `forms` are the existing forms the viewer may submit right now.
export function issueStops(i: HeritageIssue, item: Valuable | null, dir: Directory | undefined, forms: IssueForms, tolerancePermille: number): IssueStop[] {
  const me = dir?.me;
  const custodian = item?.custodian;
  const s = i.status;
  const closed = ['rejected', 'cancelled', 'lost'].includes(s);
  const order = ['requested', 'authorised', 'handed_over', 'issued', 'return_offered', 'returned'];
  const at = order.indexOf(s);
  const state = (k: number): StopState => closed ? (k <= Math.max(at, 0) ? 'done' : 'stopped') : at > k ? 'done' : at === k ? 'now' : 'later';
  const auth = i.authorisation;
  const authorisers = holderCards(dir, authoriserRoles(dir?.eoFinal), [i.requestedBy, i.recipient, custodian], 'Authorises');
  const stops: IssueStop[] = [
    { id: 'ask', n: 1, title: 'Asked for the ritual', state: 'done', mine: false, heading: 'Asked by',
      status: `${nameOf(dir, i.requestedBy)} · ${istTime(i.requestedAt)}`, detail: `${i.purpose}. For ${i.occasion}.`, cards: personByLogin(dir, i.requestedBy, 'ritual-lead', 'Asked by') },
    { id: 'authorise', n: 2, title: s === 'rejected' ? 'Refused' : 'Authorise', state: s === 'requested' ? 'waiting' : s === 'rejected' ? 'done' : state(1) === 'later' ? 'later' : 'done',
      mine: !!forms.authorise, heading: 'Authorises',
      status: auth ? `${auth.decision === 'rejected' ? 'Refused' : 'Authorised'} by ${nameOf(dir, auth.by)} · ${istTime(auth.at)}` : undefined,
      detail: forms.authorise ? 'Check the ritual and the time it is out, then authorise. The custodian can hand it over as soon as you do.'
        : 'Someone who is not the person asking, the custodian or the priest authorises before the ornament leaves the strongroom.',
      cards: auth ? personByLogin(dir, auth.by, authoriserRoles(dir?.eoFinal)[0]!, auth.decision === 'rejected' ? 'Refused by' : 'Authorised by') : authorisers, form: forms.authorise,
      wait: forms.authorise ? undefined : 'Nothing to do yet. If the ritual starts within the hour, call the person who authorises.' },
    { id: 'handover', n: 3, title: 'Hand over to the priest', state: state(1) === 'now' ? 'now' : state(1), mine: !!forms.handover, heading: 'Hands over',
      status: i.handover ? `${nameOf(dir, i.handover.by)} · ${istTime(i.handover.at)}${i.handover.weightMilligrams !== undefined ? ' · ' + grams(i.handover.weightMilligrams) : ''}` : undefined,
      detail: forms.handover ? `Weigh the ornament in front of the priest. The register says ${item?.weightMilligrams !== undefined ? grams(item.weightMilligrams) : 'no weight'} and ${item?.condition ?? 'no condition'}.`
        : 'The custodian weighs it, notes its condition and gives it to the priest.', cards: personByLogin(dir, custodian, 'asset-custodian', 'Custodian') + personByLogin(dir, i.recipient, 'ritual-worker', 'Priest'), form: forms.handover },
    { id: 'priest', n: 4, title: s === 'issued' || s === 'return_offered' ? 'With the priest' : 'Priest confirms and uses it', state: s === 'handed_over' || s === 'issued' ? 'now' : state(3) === 'later' && at < 2 ? 'later' : at >= 4 ? 'done' : closed ? 'stopped' : 'later',
      mine: !!(forms.acknowledge || forms.giveBack), heading: 'Priest',
      status: i.acknowledgement ? `Received ${istTime(i.acknowledgement.at)} · back by ${dueText(i.dueBack)}` : `Back by ${dueText(i.dueBack)}`,
      detail: forms.acknowledge ? 'Check it is the right ornament, then confirm you have it.' : forms.giveBack ? 'After the ritual, give it back to the custodian in person and press Hand back.'
        : `The priest confirms receipt, uses it for ${i.occasion}, and hands it back by ${istTime(i.dueBack)}.`,
      cards: personByLogin(dir, i.recipient, 'ritual-worker', 'Priest') + (forms.giveBack ? personByLogin(dir, custodian, 'asset-custodian', 'Give it back to') : ''), form: forms.acknowledge ?? forms.giveBack,
      wait: i.overdueAt ? `Overdue since ${istTime(i.overdueAt)}. Call the priest now.` : undefined },
    { id: 'receive', n: 5, title: 'Receive back and weigh', state: s === 'return_offered' ? 'now' : s === 'returned' ? 'done' : closed ? 'stopped' : 'later', mine: !!forms.receive, heading: 'Receives back',
      status: i.receipt ? `${nameOf(dir, i.receipt.by)} · ${istTime(i.receipt.at)}${i.receipt.weightMilligrams !== undefined ? ' · ' + grams(i.receipt.weightMilligrams) : ''}${i.receipt.discrepancyIds.length ? ' · discrepancy raised' : ''}` : undefined,
      detail: forms.receive ? `Weigh it again. Handed over at ${i.handover?.weightMilligrams !== undefined ? grams(i.handover.weightMilligrams) : 'no recorded weight'}; more than ${(tolerancePermille / 10).toLocaleString('en-IN')}% off, or a worse condition, raises a discrepancy straight away.`
        : 'The custodian weighs it again and puts it back in the strongroom.', cards: personByLogin(dir, custodian, 'asset-custodian', 'Custodian'), form: forms.receive },
  ];
  // A stop waiting on someone else is shown as waiting, not as the viewer's turn.
  for (const stop of stops) if (stop.state === 'now' && !stop.mine) stop.state = 'waiting';
  return stops;
}

function helpBlock(cards: string, lead: string) {
  return `<details class="path-help"><summary>Need help?</summary><p>${e(lead)}</p>${cards ? `<div class="person-grid">${cards}</div>` : ''}<p>Say which ornament and which ritual you are calling about. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}
// The path card inside the issue drawer. `more` holds the facts, history and audit trail that used to stand open in the drawer.
export function issuePath(i: HeritageIssue, item: Valuable | null, stops: IssueStop[], dir: Directory | undefined, options: { more: string; cancel?: string }) {
  const current = stops.find(s => s.state === 'now') ?? stops.find(s => s.state === 'waiting') ?? stops[stops.length - 1]!;
  const done = stops.filter(s => s.state === 'done').length;
  const closed = ['rejected', 'cancelled', 'lost'].includes(i.status);
  const lead = closed ? `This issue is ${issueWords[i.status]?.toLowerCase()}.` : i.status === 'returned' ? 'Back in the strongroom. Nothing more to do.'
    : current.mine ? `Your turn: ${current.title.toLowerCase()}.` : `Waiting on ${current.id === 'authorise' ? 'authorisation' : current.id === 'priest' ? 'the priest' : 'the custodian'}.`;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${stops.length}" aria-valuenow="${done}" aria-label="${done} of ${stops.length} steps done">${stops.map(s => `<span data-mark="${s.state === 'stopped' ? 'later' : s.state}"></span>`).join('')}</div>`;
  const items = stops.map(stop => {
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : stop.state === 'stopped' ? '–' : String(stop.n);
    const head = `<span class="path-mark" data-mark="${stop.state === 'stopped' ? 'later' : stop.state}" aria-hidden="true">${mark}</span>`;
    if (stop !== current || closed || i.status === 'returned') return `<li data-stop="${stop.id}:${stop.state}">${head}<div class="path-row"><b>${e(stop.title)}</b><small>${e(stop.status ?? '')}</small></div></li>`;
    const body = [`<div class="path-head"><span class="path-eyebrow">${stop.mine ? 'Your turn' : 'Waiting on ' + e(stop.heading.toLowerCase().replace(/^authorises$/, 'the person who authorises').replace(/^hands over$/, 'the custodian').replace(/^receives back$/, 'the custodian').replace(/^priest$/, 'the priest'))}</span><h3>${e(stop.title)}</h3><p>${e(stop.detail)}</p></div>`];
    body.push(`<div class="path-who"><b>${stop.mine ? 'Who is involved' : 'Who has this now'}</b><div class="person-grid">${stop.cards}</div></div>`);
    if (stop.form) body.push(`<div class="path-act">${stop.form}</div>`);
    if (stop.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${e(stop.wait)}</p>`);
    body.push(helpBlock(stop.mine ? holderCards(dir, authoriserRoles(dir?.eoFinal), [dir?.me], 'Ask') : '', stop.mine ? 'If something does not match (weight, condition, the wrong ornament), stop and call the Executive Officer before you continue.'
      : 'Call the person named above if nothing has moved by the time the ritual starts.'));
    return `<li class="path-now" data-stop="${stop.id}:${stop.state}" aria-current="step">${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const cancel = options.cancel ? `<details class="path-more heritage-cancel"><summary>Cancel this issue</summary><div class="path-more-body">${options.cancel}</div></details>` : '';
  return `<section class="eticket-path heritage-path" data-heritage-path="${e(current.id)}:${e(current.state)}">` +
    `<header class="path-top"><div><span class="path-kicker">Ritual issue · ${e(i.occasion)}</span><p class="path-lead">${e(lead)}</p></div><span class="path-count"><strong>${done}</strong>/${stops.length} done</span></header>${bar}` +
    `<ol class="path-stops">${items}</ol>${cancel}<details class="path-more"><summary>More details</summary><div class="path-more-body">${options.more}</div></details></section>`;
}

// "Your work today" on the jewellery page: only what waits on this person, each with the ornament's name first, who it is with, one button.
export type WorkRow = { title: string; sub: string; who?: string; href: string; action: string; tone?: 'urgent' | 'normal'; attr: string };
export function workCard(rows: WorkRow[], heading: string, empty: string, extra = '') {
  const list = rows.length ? `<ul class="hx-work">${rows.map(r => `<li data-heritage-work="${e(r.attr)}"${r.tone === 'urgent' ? ' data-urgent' : ''}><div><strong>${e(r.title)}</strong><small>${e(r.sub)}</small>${r.who ? `<small class="hx-who">${r.who}</small>` : ''}</div><a class="button"${r.href.startsWith('#') ? '' : ' data-opens-drawer'} href="${e(r.href)}">${e(r.action)}</a></li>`).join('')}</ul>`
    : `<p class="hx-empty">${e(empty)}</p>`;
  return `<section class="hx-today" data-heritage-today="${rows.length}"><span class="path-kicker">${e(heading)}</span>${list}${extra}</section>`;
}
// A name with a click-to-call number, for a row.
export function whoLine(dir: Directory | undefined, login: string | undefined, prefix: string) {
  if (!login) return '';
  const p = dir?.byLogin.get(login);
  const name = login === dir?.me ? 'you' : p?.name ?? login;
  const phone = p?.phone && login !== dir?.me ? ` · <a href="tel:${e(p.phone.startsWith('+') ? p.phone : '+91' + p.phone.replace(/\D/g, ''))}">☎ ${e(phoneText(p.phone))}</a>` : '';
  return `${e(prefix)} ${e(name)}${phone}`;
}

// Any other heritage record (inspection, discrepancy, cover, incident) as the same card: where it stands in one sentence, the viewer's own
// turns with the existing forms, who has it otherwise (person cards), "Need help?", and everything else under "More details".
export type Turn = { title: string; detail: string; form: string; attr: string; fold?: boolean };
export const unsection = (html: string) => html.replace(/^<section[^>]*>\s*<h2[^>]*>[^<]*<\/h2>/, '').replace(/<\/section>$/, '');
export function recordCard(o: { kicker: string; lead: string; attr: string; turns: Turn[]; waiting?: { heading: string; text: string; cards: string }; more: string; help?: string; top?: string }) {
  const turns = o.turns.filter(t => !t.fold).map(t => `<div class="path-open hx-turn" data-heritage-turn="${e(t.attr)}"><div class="path-head"><span class="path-eyebrow">Your turn</span><h3>${e(t.title)}</h3><p>${e(t.detail)}</p></div><div class="path-act">${t.form}</div></div>`).join('');
  const folds = o.turns.filter(t => t.fold).map(t => `<details class="path-more hx-fold" data-heritage-turn="${e(t.attr)}"><summary>${e(t.title)}</summary><div class="path-more-body"><p>${e(t.detail)}</p>${t.form}</div></details>`).join('');
  const waiting = o.waiting ? `<div class="path-open hx-turn hx-wait"><div class="path-head"><span class="path-eyebrow">${e(o.waiting.heading)}</span><p>${e(o.waiting.text)}</p></div><div class="person-grid">${o.waiting.cards}</div>${o.help ?? ''}</div>` : '';
  return `<section class="eticket-path heritage-path hx-item" data-heritage-record="${e(o.attr)}"><span class="path-kicker">${e(o.kicker)}</span><p class="hx-big">${e(o.lead)}</p>${o.top ?? ''}${turns}${waiting}${folds}<details class="path-more"><summary>More details</summary><div class="path-more-body">${o.more}</div></details></section>`;
}
export const needHelp = (text: string) => `<details class="path-help"><summary>Need help?</summary><p>${e(text)}</p><p>There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
