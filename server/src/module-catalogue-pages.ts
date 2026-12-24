import { templeIdentifier } from './temple-profile.ts';
// Module catalogue and temple identity screens (M02-01..03; pre-GCP batch 7): /temple/modules for the executive officer and /ministry/modules for
// Ministry registry officers. src/module-catalogue.ts and src/temple-identity.ts authorize every read and action; these pages decide only what to show.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { ModuleCatalogue } from './module-catalogue.ts';
import type { TempleIdentity } from './temple-identity.ts';
import { administratorLabel, administratorOf } from './module-administrators.ts';
import { districtName } from './district-name.ts';

const e = escapeHtml;
export const templeModulesUrl = '/temple/modules';
export const ministryModulesUrl = '/ministry/modules';
const state = (s: string) => s === 'active' ? chip(s, 'ok') : ['suspended', 'retired', 'rejected', 'declined'].includes(s) ? chip(s, 'danger') : s === 'published' ? chip(s, 'ok') : chip(s.replaceAll('_', ' '), 'neutral');
const textarea = (name: string, label: string, attrs = '', value = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
type Catalogue = Awaited<ReturnType<ModuleCatalogue['catalogue']>>;
type Versions = Awaited<ReturnType<TempleIdentity['versions']>>;

function catalogueBody(v: Catalogue) {
  const rules = `<details class="note" data-rg-rules="${v.rules.productionReady ? 'ready' : 'pending'}"><summary>Rules RG-1 to RG-3: ${v.rules.productionReady ? 'decided by the department' : 'proposed values awaiting the department'}</summary><ul>${
    Object.entries(v.rules.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;
  const head = ['Module', 'State', 'Depends on', 'Setup recorded', 'Rules', 'Future commitments', 'If changed', ''];
  const rows = v.modules.map(m => {
    const deps = m.dependencies.length ? m.dependencies.map(d => `<span data-dependency="${e(m.module)}>${e(d.module)}:${d.enforced ? 'enforced' : 'recommended'}">${e(d.module)} ${state(d.state)}${d.enforced ? '' : ' <small>(recommended)</small>'}</span>`).join(', ') : '—';
    const setup = Object.entries(m.setup).map(([k, n]) => `${e(k)} ${n}`).join(', ') || '—';
    const preview = [m.preview.activate ? (m.preview.activate.blockedBy.length ? `Activation needs ${e(m.preview.activate.blockedBy.join(', '))} active first` : 'Can be activated') + (m.preview.activate.recommended.length ? `; recommended first: ${e(m.preview.activate.recommended.join(', '))}` : '') + (m.preview.activate.productionBlockedByRules ? '; rules not yet decided' : '') : '',
      m.preview.suspend ? `Suspension affects ${m.preview.suspend.commitments} commitment(s)${m.preview.suspend.blockedBy.length ? '; suspend ' + e(m.preview.suspend.blockedBy.join(', ')) + ' first' : ''}` : '',
      m.preview.retire?.refusedForCommitments ? 'Retirement refused while commitments remain' : ''].filter(Boolean).join('. ');
    const open = v.requests.find(r => r.module === m.module && r.status === 'requested');
    const req = v.viewer === 'ministry' && v.can.request && !open && !m.pendingChange && m.next.length ? form('/v1/modules/requests', 'module-request', hidden('requestKey', key('mr')) + hidden('module', m.module) + select('to', 'Ask for', m.next.map(n => [n, n === 'active' ? 'Activation' : n === 'suspended' ? 'Suspension' : 'Retirement'] as [string, string])) +
      textarea('reason', 'Why', 'rows="2" required minlength="10" maxlength="300"'), 'Request', true) : open ? `<span data-request-open="${e(m.module)}">Requested ${e(open.to)}</span>` : m.pendingChange ? `<span data-change-pending="${e(m.module)}">Ministry change pending: ${e(m.pendingChange.to)}</span>` : '';
    const decision = m.pendingChange?.canDecide ? form('/v1/hospitality/module/decide', 'module-decision', hidden('change', m.pendingChange.id) + hidden('returnTo', 'module-catalogue') +
      select('decision', 'Decision', [['', 'Choose a decision'], ['approve', 'Approve'], ['reject', 'Reject']]) + input('reason', 'Decision reason', 'required minlength="5" maxlength="250"'), 'Record decision') : '';
    const fields = [`<strong>${e(m.label)}</strong><br><small>${e(m.does)}</small>`, `<span data-module-state="${e(m.module)}:${m.state}">${state(m.state)}</span>`, deps, setup,
      m.rules.family ? `<span data-module-rules="${e(m.module)}:${m.rules.decided}/${m.rules.total}">${m.rules.decided}/${m.rules.total} decided</span>` : '—', `<span data-module-commitments="${e(m.module)}:${m.commitments}">${m.commitments}</span>`, `<small data-module-preview="${e(m.module)}">${preview}</small>`, req + decision];
    // Preserve the individual sort keys and keep labels out of the searchable text.
    return fields.map((value, i) => i >= 2 && i <= 6
      ? `<span aria-hidden="true" class="module-field-label" data-label="${e(head[i])}"></span>${value || '—'}`
      : value);
  });
  const catalogue = table({ caption: 'Modules', attrs: 'data-module-catalogue', head, rows, empty: '' });
  const requests = table({ caption: 'Module requests', attrs: 'data-module-requests', head: ['Number', 'Module', 'Asked for', 'Status', 'At request', ''], rows: v.requests.map(r => [e(r.number), e(r.module), e(r.to), `<span data-request="${e(r.number)}:${r.status}">${state(r.status)}</span>`,
    `<small>${r.preview.missingDependencies.length ? 'missing ' + e(r.preview.missingDependencies.join(', ')) + '; ' : ''}${r.preview.commitments} commitment(s)</small>`,
    v.viewer === 'ministry' && v.can.forward && r.status === 'requested' ? form('/v1/modules/requests/handle', 'module-request-handle', hidden('request', r.id) + select('outcome', 'Outcome', [['forward', 'Forward as a module change'], ['decline', 'Decline']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record', true)
      : v.viewer === 'temple' && r.status === 'requested' && r.requestedBy === v.personId ? form('/v1/modules/requests/withdraw', 'module-request-withdraw', hidden('request', r.id), 'Withdraw', true) : '']), empty: 'No requests.' });
  const impacts = v.impacts.length ? table({ caption: 'Impact assessments and reactivation follow-up', attrs: 'data-module-impacts', head: ['Module', 'Change', 'Kind', 'Commitments', 'Acknowledged'],
    rows: v.impacts.map(i => [e(i.module), `${e(i.from)} → ${e(i.to)}`, e(i.kind), `<span data-impact="${e(i.module)}:${i.kind}:${i.count}">${i.count}</span> ${e(Object.entries(i.byKind).map(([k, n]) => `${k} ${n}`).join(', '))}`, i.acknowledged ? e(i.acknowledged.by) : '—']), empty: '' }) : '';
  return '<p class="note">Every module of the temple with what it does, what it depends on, the setup already recorded, its rules and the dated commitments it holds. The executive officer requests a change; the Ministry decides with two people.</p>' +
    rules + `<p data-ticketing-state="${e(v.ticketing.state)}">Ticketing (darshan and seva): ${state(v.ticketing.state)} — managed in the temple registry.</p>` + catalogue + section('Requests', requests) + impacts;
}

// MA-1 (Shashi 2026-12-18): the temple's own view. One card per module: open or not, the request in flight with its three steps (the module's
// administrator asks, the Executive Officer approves, the District Commissioner approves), and the one thing the viewer can do. The Executive
// Officer sees the requests waiting for them first. No switch: the District Commissioner's approval opens or closes the module.
// Each module's own first page, for the "Open it" link of an open module.
const moduleHome: Record<string, string> = { ticketing: '/temple/catalogue', funds: '/temple/donations', accommodation: '/temple/accommodation', prasada: '/temple/prasada',
  procurement: '/temple/stores', maintenance: '/temple/assets', rituals: '/temple/rituals', governance: '/temple/governance', festivals: '/temple/festivals',
  amenities: '/temple/amenities', sanitation: '/temple/sanitation', estate: '/temple/estate', grievances: '/temple/grievances', heritage: '/temple/heritage',
  tenders: '/temple/tenders', oversight: '/temple/oversight', mantapa: '/temple/institutions', publications: '/temple/institutions', education: '/temple/institutions',
  goshala: '/temple/institutions', scholarships: '/temple/institutions', affiliates: '/temple/institutions' };
type Holder = { name: string; you?: boolean };
// `people`: holders of the administrator roles, 'executive-officer' and 'deputy-commissioner' (the District Commissioner), to name who acts next.
// `reach`: the pages in the viewer's menu. "Open it" shows only when the viewer can open the module's first page (no dead links).
export function templeModulesBody(v: Catalogue, people: Record<string, Holder[]> = {}, reach?: Set<string>) {
  const rows = [...v.others.map(o => ({ module: o.module, label: o.label, does: o.module === 'ticketing' ? 'Darshan and seva tickets at the counter and gate.' : 'Donation receipts, hundi counting and bank deposits.', state: o.state, next: o.next })),
    ...v.modules.map(m => ({ module: m.module, label: m.label, does: m.does, state: m.state, next: m.next }))];
  const labelOf = (module: string) => rows.find(r => r.module === module)?.label ?? module;
  const names = (role: string) => (people[role] ?? []).map(p => p.you ? `${p.name} (you)` : p.name);
  const eoName = names('executive-officer')[0], dcName = names('deputy-commissioner')[0];
  const eoWho = eoName ? `${eoName} (EO)` : 'the EO', dcWho = dcName ? `${dcName} (District Commissioner)` : 'the District Commissioner';
  const awaiting = v.eo ? v.requests.filter(r => r.status === 'awaiting_eo') : [];
  const eoCards = awaiting.map(r => `<section class="ma-card" id="ma-eo-${e(r.module)}" data-ma-eo="${e(r.module)}:${e(r.to)}"><p class="ma-kicker">${r.to === 'active' ? 'Open a module' : 'Close a module'}</p><h3>${e(r.to === 'active' ? 'Open ' : 'Close ')}${e(labelOf(r.module))}</h3>` +
    `<p>${e([names(r.requestedRole ?? '')[0], administratorLabel(r.requestedRole ?? '') ?? 'Administrator'].filter(Boolean).join(', '))} asked on ${e(r.requestedAt.slice(0, 10))}: “${e(r.reason)}”</p>` +
    form('/v1/modules/requests/eo', 'module-request-eo-approve', hidden('request', r.id) + hidden('outcome', 'approve') + textarea('note', 'Note for the District Commissioner', 'rows="2" required minlength="5" maxlength="300"', `Checked. Please ${r.to === 'active' ? 'open' : 'close'} ${labelOf(r.module)}.`), 'Approve and send to the DC') +
    `<details class="decide-back"><summary>Send back instead</summary>${form('/v1/modules/requests/eo', 'module-request-eo-back', hidden('request', r.id) + hidden('outcome', 'send_back') + textarea('note', 'Why it goes back', 'rows="2" required minlength="5" maxlength="300"'), 'Send back')}</details></section>`).join('');
  let open = 0, withEo = 0, withDc = 0, closed = 0;
  const body = rows.map(m => {
    const isOpen = m.state === 'active';
    const r = v.requests.find(x => x.module === m.module && (x.status === 'awaiting_eo' || x.status === 'requested'));
    if (r?.status === 'awaiting_eo') withEo++; else if (r) withDc++; else if (isOpen) open++; else closed++;
    const mine = v.asks.includes(m.module);
    const admin = administratorOf(m.module) ?? '';
    const adminLabel = administratorLabel(admin) ?? 'Module administrator';
    const holders = names(admin);
    const status = r ? (r.status === 'awaiting_eo' ? chip(v.eo ? 'Waiting for you' : 'Waiting for the EO', 'warn') : chip('With the District Commissioner', 'neutral'))
      : isOpen ? chip('Open', 'ok') : chip('Not open', 'neutral');
    // A module without an administrator role (government oversight) is asked for by the EO.
    const who = !admin ? `${e(eoName ?? 'Executive Officer')}<br><small>Executive Officer (no administrator for this module)</small>`
      : holders.length ? `${e(holders.join(', '))}<br><small>${e(adminLabel)}</small>` : `<span class="ma-nobody" data-ma-nobody="${e(m.module)}">Nobody holds ${e(adminLabel)}</span>`;
    const verb = r?.to === 'active' ? 'opens' : 'closes';
    const next = r?.status === 'awaiting_eo' ? (v.eo ? `You approve, then ${dcWho} decides` : `${eoWho} approves, then ${dcWho} decides`)
      : r ? `${dcWho} decides. The EO approved on ${(r.eoApproved?.at ?? r.requestedAt).slice(0, 10)}. It ${verb} the moment the DC approves.`
      : isOpen ? 'Nothing to do'
      : !admin ? `${eoWho} asks, then ${dcWho} decides`
      : holders.length ? `${holders[0]} asks first, then ${eoWho} and ${dcWho}`
      : `Give someone the ${adminLabel} role first (Users & Roles)`;
    // The last answer to a request that was turned down stays visible until a new request is made (Red Team Phase 5 defect P5-D01).
    const last = !r ? v.requests.find(x => x.module === m.module) : undefined;
    const turnedDown = last && last.status === 'declined' && last.declined ? `<br><small class="ma-declined" data-ma-declined="${e(m.module)}">${last.declined.eo ? 'The EO sent it back' : 'The District Commissioner declined it'} on ${e(last.declined.at.slice(0, 10))}: “${e(last.declined.note)}”. Fix what was asked and ask again.</small>` : '';
    const to = isOpen ? 'suspended' : 'active';
    const askLabel = isOpen ? 'Ask to close' : v.eo && !holders.some(h => h.endsWith('(you)')) ? 'Ask to open yourself' : 'Ask to open';
    const ask = !r && mine && m.next.includes(to) ? `<details class="ma-ask" data-ma-ask="${e(m.module)}"><summary>${e(askLabel)}</summary>` + form('/v1/modules/requests', isOpen ? 'module-close-request' : 'module-open-request', hidden('requestKey', key('mr')) + hidden('module', m.module) + hidden('to', to) +
      textarea('reason', v.eo ? 'Why (goes straight to the District Commissioner)' : isOpen ? 'Why it should close (goes to the EO)' : 'Why (goes to the EO)', 'rows="2" required minlength="10" maxlength="300"', isOpen ? '' : `We are ready to start using ${m.label}.`), isOpen ? 'Ask to close' : 'Ask to open', true) + '</details>' : '';
    const withdraw = r && r.requestedBy === v.personId ? form('/v1/modules/requests/withdraw', 'module-request-withdraw', hidden('request', r.id), 'Withdraw the request', true) : '';
    const approve = r?.status === 'awaiting_eo' && v.eo ? `<a href="#ma-eo-${e(m.module)}">Approve or send back</a>` : '';
    const go = isOpen && moduleHome[m.module] && (!reach || reach.has(moduleHome[m.module])) ? `<a href="${e(moduleHome[m.module])}">Open it</a>` : '';
    const users = admin && !holders.length && !isOpen && !r && v.eo ? `<a href="/temple/users">Users &amp; Roles</a>` : '';
    return { r, html: `<tr data-ma-module="${e(m.module)}:${e(m.state)}"${r?.status === 'awaiting_eo' && v.eo ? ' class="ma-row-now"' : ''}><td><strong>${e(m.label)}</strong><br><small>${e(m.does)}</small></td><td>${status}</td><td>${who}</td><td><small>${e(next)}</small>${turnedDown}</td><td class="ma-actions">${approve}${go}${ask}${withdraw}${users}</td></tr>` };
  });
  // Requests in flight first, then open modules, then the rest (the order the person acts on).
  const rank = (x: typeof body[number], i: number) => (x.r?.status === 'awaiting_eo' ? 0 : x.r ? 1 : rows[i].state === 'active' ? 2 : 3);
  const sorted = body.map((x, i) => ({ x, i, k: rank(x, i) })).sort((a, b) => a.k - b.k || a.i - b.i).map(o => o.x.html).join('');
  const tile = (n: number, label: string, kind = '') => `<div class="ma-tile${kind ? ' ma-tile-' + kind : ''}" data-ma-count="${e(label)}:${n}"><b>${n}</b><span>${e(label)}</span></div>`;
  const summary = `<div class="ma-tiles">${tile(open, 'Open')}${tile(withEo, v.eo ? 'Waiting for you' : 'Waiting for the EO', withEo ? 'now' : '')}${tile(withDc, 'With the District Commissioner')}${tile(closed, 'Not open')}</div>`;
  const table = `<div class="ma-table-wrap"><table class="ma-table" data-module-status><caption class="sr-only">Every module of the temple</caption><thead><tr><th>Module</th><th>Status</th><th>Who asks to open or close it</th><th>What happens next</th><th></th></tr></thead><tbody>${sorted}</tbody></table></div>`;
  return summary + (awaiting.length ? section('Waiting for you', `<p class="note">If you approve, the request goes to the District Commissioner. One decision each.</p>${eoCards}`) : '') +
    `<p class="note">The module’s administrator asks to open or close it. The EO approves, then the District Commissioner approves, and the module is open (or closed). Modules that are not open are not in the menu; they are listed only here.</p>` +
    table;
}

// The temple's logo for printed receipts: shown with the upload for the executive officer (own temple only).
function logoSection(v: Versions) {
  if (v.viewer !== 'temple' || !v.can.draft) return '';
  const l = v.logo;
  return section('Temple logo', `<div data-temple-logo="${l ? l.version : 'none'}"><p class="note">The logo is printed at the top of receipts and records. PNG or JPEG, up to 1 MB, preferably square. ${l ? 'Uploading a new one replaces it.' : 'Until one is uploaded the mytemple logo is printed.'}</p>` +
    `<p><img src="/temple/logo${l ? '?v=' + l.version : ''}" alt="Current temple logo" width="96" height="96" data-temple-logo-preview style="object-fit:contain;border:1px solid #1a1a1a;border-radius:8px;padding:4px;background:#fff"></p>` +
    `<form method="post" action="/v1/temple-identity/logo" data-logo-upload><label>Logo file <input type="file" name="logo" accept="image/png,image/jpeg" required></label> <button type="submit">Upload logo</button> <span role="status" data-logo-status></span></form>` +
    (l?.previous?.length ? `<h4>Earlier logos</h4><ul data-logo-history>${l.previous.map(x => `<li data-logo-previous="${x.version}"><a href="/temple/logo?version=${x.version}">Logo version ${x.version}</a> · ${e(new Date(x.uploadedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }))} · ${Math.ceil(x.size / 1024)} KB</li>`).join('')}</ul>` : '') + '</div>');
}


// The identity form: the temple's name and deity, one campus and up to eight shrines, each in every required language (English and Kannada at the
// pilot). The names are the public face of the temple, so every language is required and must be written in its own script.
type IdentityContent = NonNullable<Versions['current']>['content'];
const langName = (l: string) => ({ en: 'English', kn: 'Kannada', ta: 'Tamil', te: 'Telugu', hi: 'Hindi' } as Record<string, string>)[l] ?? l;
function identityFields(langs: string[], c?: IdentityContent) {
  const field = (name: string, label: string, l: string, value = '', required = true) =>
    `<label>${e(label)} (${e(langName(l))}) <input name="${e(name)}_${e(l)}" value="${e(value)}" maxlength="${name === 'desc' ? 1000 : 120}"${required ? ' required' : ''}${l === 'kn' ? ' lang="kn"' : ''}></label>`;
  const pair = (name: string, label: string, values?: Record<string, string>, required = true) => langs.map(l => field(name, label, l, values?.[l] ?? '', required)).join('');
  const campus = c?.campuses[0];
  const rows = Math.min(8, Math.max(2, (c?.shrines.length ?? 0) + 1));
  const shrines = Array.from({ length: rows }, (_, i) => {
    const sh = c?.shrines[i], n = i + 1;
    return `<fieldset class="identity-shrine" data-shrine-row="${n}"><legend>Shrine ${n}${i === 0 ? '' : ' (optional)'}</legend>` +
      `<label>Short code <input name="shrine${n}_code" value="${e(sh?.code ?? '')}" maxlength="16" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,15}" placeholder="VISHNU"></label>` +
      pair(`shrine${n}`, 'Shrine name', sh?.names, false) + pair(`shrine${n}_deity`, 'Deity of the shrine', sh?.deity, false) + '</fieldset>';
  }).join('');
  return `<fieldset><legend>The temple</legend>${pair('name', 'Temple name', c?.names)}${pair('deity', 'Presiding deities', c?.deity)}${pair('desc', 'About the temple (optional)', c?.description, false)}</fieldset>` +
    `<fieldset><legend>Campus</legend><label>Short code <input name="campus_code" value="${e(campus?.code ?? 'MAIN')}" maxlength="16" required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,15}"></label>${pair('campus', 'Campus name', campus?.names)}</fieldset>` +
    `<p class="hint">Each shrine needs a short code and its name and deity in every language. Leave unused shrine rows empty.</p>${shrines}`;
}

// Exported for the Temple details page (src/temple-profile-view.ts), where the temple's identity lives.
export const identitySection = (v: Versions, back: string) => identityBody(v, back);
function identityBody(v: Versions, back: string) {
  const langs = v.languages;
  const current = v.current ? `<div data-identity-current="${v.current.version}">${langs.map(l => `<p lang="${e(l)}" data-identity-name="${e(l)}"><strong>${e(v.current!.content.names[l] ?? '')}</strong> · ${e(v.current!.content.deity[l] ?? '')}</p>`).join('')}` +
    `<p>${v.current.content.campuses.length} campus(es), ${v.current.content.shrines.length} shrine(s) · version ${v.current.version} · <a href="/temple-identity/${e(v.temple.id)}" data-identity-public>public page</a></p></div>` : '<p class="empty" data-identity-current="none">Nothing published yet.</p>';
  const open = v.versions.find(x => x.status === 'draft');
  const draft = v.can.draft ? form('/v1/temple-identity', 'identity-draft', (open ? hidden('profile', open.id) : hidden('requestKey', key('tid'))) + identityFields(langs, (open ?? v.current)?.content), open ? 'Save draft' : 'Start a new version', true) +
    (open ? form('/v1/temple-identity/submit', 'identity-submit', hidden('profile', open.id), 'Submit for publication', true) : '') : '';
  const rows = v.versions.map(x => [String(x.version), `<span data-identity-version="${x.version}:${x.status}">${state(x.status)}</span>`, langs.map(l => e(x.content.names[l] ?? '—')).join(' / '), x.rollbackOf ? `rollback to v${x.rollbackOf.version}: ${e(x.rollbackOf.reason)}` : '',
    v.can.decide && x.status === 'submitted' ? form('/v1/temple-identity/decide', 'identity-decide', hidden('profile', x.id) + select('outcome', 'Decision', [['approved', 'Publish'], ['rejected', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record', true)
      : v.can.rollback && x.status === 'superseded' ? form('/v1/temple-identity/rollback', 'identity-rollback', hidden('temple', v.temple.id) + hidden('version', String(x.version)) + hidden('requestKey', key('rb')) + input('reason', 'Why roll back', 'required minlength="10" maxlength="300"'), `Roll back to v${x.version}`, true) : '']);
  return logoSection(v) + section('Public identity', current + draft + table({ caption: 'Versions', attrs: 'data-identity-versions', head: ['Version', 'Status', 'Name', 'Note', ''], rows, empty: 'No versions.' })) + `<p><a href="${e(back)}">Back</a></p>`;
}

export async function templeModulesPage(cat: ModuleCatalogue, id: TempleIdentity, session: string, people: Record<string, Holder[]> = {}, reach?: Set<string>): Promise<{ main: Panel; scripts: string[] }> {
  const v = await cat.catalogue(session);
  const more = `<details class="path-more" data-module-tables><summary>More details: dependencies, setup, rules and every request as a table</summary><div class="path-more-body">${catalogueBody(v)}</div></details>`;
  return { main: drawer({ id: 'page-title', title: 'Modules', subtitle: `${v.temple.name} · ${v.today} (IST)`, close: '/temple', body: templeModulesBody(v, people, reach) + more }), scripts: ['/staff/media-upload.js'] };
}
// `ticketing`: temples that asked to open e-ticketing (the registry path, src/registry.ts), listed with the other requests so the Ministry
// operator finds them where the desk sends them. Each row links to the temple's registry page, where the forward form is.
export async function ministryModulesPage(cat: ModuleCatalogue, id: TempleIdentity, session: string, query: URLSearchParams,
  ticketing: { templeId: string; name: string; href: string; state: string; kinds: string[]; since: string }[] = [],
  // Optional guided cards above the tables, one per open request or pending change (src/module-path.ts), built from the same queue.
  cards?: (queue: Awaited<ReturnType<ModuleCatalogue['ministryQueue']>>) => Promise<string>): Promise<{ main: Panel; drawer?: Panel }> {
  const all = await cat.ministryQueue(session);
  const focus = query.get('temple');
  const q = focus ? { ...all, changes: all.changes.filter(c=>c.templeId===focus), requests: all.requests.filter(r=>r.institution===focus) } : all;
  const queue = table({ caption: 'Pending module changes', attrs: 'data-module-queue', head: ['Temple', 'Module', 'Change', 'Proposed by', 'Impact', ''], rows: q.changes.map(c => [`<a href="${ministryModulesUrl}?temple=${e(c.templeId)}">${e(c.templeId)}</a>`, e(c.module), `${e(c.from)} → ${e(c.to)}`, e(c.proposedBy),
    c.needsImpact ? (c.impact ? `<span data-change-impact="${e(c.id)}:${c.impact.count}">${c.impact.count} commitment(s), acknowledged</span>` : '<span data-change-impact="none">not assessed</span>') : '—',
    (c.needsImpact ? form('/v1/modules/impact', 'module-impact', hidden('change', c.id) + input('note', 'Acknowledgement', 'required minlength="10" maxlength="500"'), c.impact ? 'Reassess' : 'Assess and acknowledge', true) : '') +
    (c.proposedBy !== q.personId ? form('/v1/hospitality/module/decide', 'module-decide', hidden('change', c.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Decide', true) : '')]), empty: 'No pending changes.' });
  const eticket = ticketing.filter(t => !focus || t.templeId === focus).map(t => [`<a href="${e(t.href)}">E-ticketing</a>`, e(t.name), 'E-ticketing', e(t.state), e(`${t.kinds.join(', ') || 'darshan, seva'} · asked ${t.since}`)]);
  const requests = table({ caption: 'Executive officer requests', attrs: 'data-ministry-requests', head: ['Number', 'Temple', 'Module', 'Asked for', 'Reason'], rows: [...eticket, ...q.requests.map(r => [`<a href="${ministryModulesUrl}?temple=${e(r.institution)}">${e(r.number)}</a>`, e(r.institution), e(r.module), e(r.to), e(r.reason)])], empty: 'No open requests.' });
  const top = cards ? await cards(q).catch(() => '') : '';
  const tables = section('Requests', requests) + section('Pending changes', queue);
  const main = drawer({ id: 'page-title', title: 'Temple modules', subtitle: 'Requests, pending changes and their impact', close: '/ministry',
    body: top ? top + `<details class="path-more" data-module-tables><summary>More details: every request and change as a table</summary><div class="path-more-body">${tables}</div></details>` : tables });
  const temple = query.get('temple');
  if (!temple) return { main };
  const v = await cat.catalogue(session, temple);
  return { main, drawer: drawer({ id: 'temple-modules', title: v.temple.name, subtitle: `${templeIdentifier(v.temple)} · ${districtName(v.temple.jurisdiction)}`, close: ministryModulesUrl, body: catalogueBody(v) }) };
}

// Public page of a temple's published identity, in the language asked for (first required language otherwise).
export function publicIdentityPage(p: NonNullable<Awaited<ReturnType<TempleIdentity['publicProfile']>>>, lang: string | null) {
  const l = lang && p.languages.includes(lang) ? lang : p.languages[0];
  const name = (n: Record<string, string>) => e(n[l] ?? '');
  const switcher = p.languages.map(x => x === l ? `<strong>${e(x)}</strong>` : `<a href="?lang=${e(x)}">${e(x)}</a>`).join(' · ');
  return `<!doctype html><html lang="${e(l)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name(p.content.names)}</title><link rel="stylesheet" href="/public/grievance.css"></head><body><main class="public">` +
    `<p data-lang-switch>${switcher}</p><h1 data-public-identity="${p.version}">${name(p.content.names)}</h1><p>${name(p.content.deity)}</p>${p.content.description[l] ? `<p>${name(p.content.description)}</p>` : ''}` +
    p.content.campuses.map(c => `<section><h2>${name(c.names)}</h2><ul>${p.content.shrines.filter(s => s.campus === c.code).map(s => `<li>${name(s.names)} · ${name(s.deity)}</li>`).join('')}</ul></section>`).join('') +
    `<p><small>${e(templeIdentifier(p))} · version ${p.version} · published ${e(p.publishedOn)}</small></p></main></body></html>`;
}
