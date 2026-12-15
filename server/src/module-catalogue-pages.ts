import { templeIdentifier } from './temple-profile.ts';
// Module catalogue and temple identity screens (M02-01..03; pre-GCP batch 7): /temple/modules for the executive officer and /ministry/modules for
// Ministry registry officers. src/module-catalogue.ts and src/temple-identity.ts authorize every read and action; these pages decide only what to show.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { ModuleCatalogue } from './module-catalogue.ts';
import type { TempleIdentity } from './temple-identity.ts';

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
    const req = v.can.request && !open && !m.pendingChange && m.next.length ? form('/v1/modules/requests', 'module-request', hidden('requestKey', key('mr')) + hidden('module', m.module) + select('to', 'Ask for', m.next.map(n => [n, n === 'active' ? 'Activation' : n === 'suspended' ? 'Suspension' : 'Retirement'] as [string, string])) +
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

function identityBody(v: Versions, back: string) {
  const langs = v.languages;
  const current = v.current ? `<div data-identity-current="${v.current.version}">${langs.map(l => `<p lang="${e(l)}" data-identity-name="${e(l)}"><strong>${e(v.current!.content.names[l] ?? '')}</strong> · ${e(v.current!.content.deity[l] ?? '')}</p>`).join('')}` +
    `<p>${v.current.content.campuses.length} campus(es), ${v.current.content.shrines.length} shrine(s) · version ${v.current.version} · <a href="/temple-identity/${e(v.temple.id)}" data-identity-public>public page</a></p></div>` : '<p class="empty" data-identity-current="none">Nothing published yet.</p>';
  const sample = JSON.stringify({ names: Object.fromEntries(langs.map(l => [l, ''])), deity: Object.fromEntries(langs.map(l => [l, ''])), description: {}, campuses: [{ code: 'MAIN', names: Object.fromEntries(langs.map(l => [l, ''])) }], shrines: [] }, null, 1);
  const open = v.versions.find(x => x.status === 'draft');
  const draft = v.can.draft ? form('/v1/temple-identity', 'identity-draft', (open ? hidden('profile', open.id) : hidden('requestKey', key('tid'))) + textarea('contentJson', `Identity (names in ${langs.join(', ')})`, 'required rows="10"', open ? JSON.stringify(open.content, null, 1) : sample), open ? 'Save draft' : 'Start a new version', true) +
    (open ? form('/v1/temple-identity/submit', 'identity-submit', hidden('profile', open.id), 'Submit for publication', true) : '') : '';
  const rows = v.versions.map(x => [String(x.version), `<span data-identity-version="${x.version}:${x.status}">${state(x.status)}</span>`, langs.map(l => e(x.content.names[l] ?? '—')).join(' / '), x.rollbackOf ? `rollback to v${x.rollbackOf.version}: ${e(x.rollbackOf.reason)}` : '',
    v.can.decide && x.status === 'submitted' ? form('/v1/temple-identity/decide', 'identity-decide', hidden('profile', x.id) + select('outcome', 'Decision', [['approved', 'Publish'], ['rejected', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record', true)
      : v.can.rollback && x.status === 'superseded' ? form('/v1/temple-identity/rollback', 'identity-rollback', hidden('temple', v.temple.id) + hidden('version', String(x.version)) + hidden('requestKey', key('rb')) + input('reason', 'Why roll back', 'required minlength="10" maxlength="300"'), `Roll back to v${x.version}`, true) : '']);
  return section('Public identity', current + draft + table({ caption: 'Versions', attrs: 'data-identity-versions', head: ['Version', 'Status', 'Name', 'Note', ''], rows, empty: 'No versions.' })) + `<p><a href="${e(back)}">Back</a></p>`;
}

export async function templeModulesPage(cat: ModuleCatalogue, id: TempleIdentity, session: string): Promise<{ main: Panel }> {
  const v = await cat.catalogue(session);
  const i = await id.versions(session).catch(() => null);
  return { main: drawer({ id: 'page-title', title: 'Modules and identity', subtitle: `${v.temple.name} · ${v.today} (IST)`, close: '/temple', body: catalogueBody(v) + (i ? identityBody(i, templeModulesUrl) : '') }) };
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
  const i = await id.versions(session, temple).catch(() => null);
  return { main, drawer: drawer({ id: 'temple-modules', title: v.temple.name, subtitle: `${templeIdentifier(v.temple)} · ${v.temple.jurisdiction}`, close: ministryModulesUrl, body: catalogueBody(v) + (i ? identityBody(i, ministryModulesUrl) : '') }) };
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
