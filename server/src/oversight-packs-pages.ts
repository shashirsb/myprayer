// Ministry screens for monthly oversight packs, public disclosures and the privileged-access review (M18-02; pre-GCP batch 7):
// /ministry/oversight/packs[/<id>], /ministry/oversight/disclosures/<id>, and the public page /oversight-disclosures/<id>.
// src/oversight-packs.ts authorizes every read and action; these pages decide only what to show.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { OversightPacks } from './oversight-packs.ts';
import { districtName } from './district-name.ts';

const e = escapeHtml;
export const packsUrl = '/ministry/oversight/packs';
export const packUrl = (id: string) => packsUrl + '/' + encodeURIComponent(id);
export const disclosureUrl = (id: string) => '/ministry/oversight/disclosures/' + encodeURIComponent(id);
export const publicDisclosureUrl = (id: string) => '/oversight-disclosures/' + encodeURIComponent(id);
const state = (s: string) => ['released', 'published', 'completed'].includes(s) ? chip(s, 'ok') : ['rejected', 'withdrawn'].includes(s) ? chip(s, 'danger') : s === 'superseded' ? chip(s, 'neutral') : chip(s, 'warn');
const findingLabels: Record<string, string> = { many_downloads: 'Many downloads', repeated_approvals_of_one_requester: 'Repeated approvals of one requester', unused_privilege: 'Unused privilege' };

// Figures as nested lists (numbers, or "<N" where suppressed).
function figuresHtml(v: unknown, depth = 0): string {
  if (Array.isArray(v)) return table({ caption: 'Rows', head: Object.keys((v[0] ?? {}) as object), rows: v.map(r => Object.values(r as object).map(x => e(String(x)))), empty: 'None.' });
  if (v && typeof v === 'object') return `<dl class="facts" data-figures-depth="${depth}">` + Object.entries(v).map(([k, x]) => `<dt>${e(k)}</dt><dd data-figure="${e(k)}">${x && typeof x === 'object' ? figuresHtml(x, depth + 1) : e(String(x))}</dd>`).join('') + '</dl>';
  return e(String(v));
}

type Overview = Awaited<ReturnType<OversightPacks['overview']>>;
function overviewBody(v: Overview) {
  const rules = v.rules ? `<details class="note" data-op-rules="${v.rules.productionReady ? 'ready' : 'pending'}"><summary>Rules OP-1 to OP-3: ${v.rules.productionReady ? 'decided by the department' : 'proposed values awaiting the department'} · counts below ${v.settings.suppressBelow} suppressed in disclosures · access reviewed every ${v.settings.reviewIntervalDays} days</summary><ul>${
    Object.entries(v.rules.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>` : '';
  const district = v.scope.jurisdiction ? '' : input('jurisdiction', 'District', 'required pattern="[a-z0-9\\-]{3,64}"');
  const prepare = v.can.prepare ? form('/v1/oversight/packs', 'pack-prepare', hidden('requestKey', key('pck')) + district + input('month', 'Month', `type="month" required max="${e(v.lastEndedMonth)}" value="${e(v.lastEndedMonth)}"`) +
    '<p class="consequence">Counts from the records for the month, sealed with a checksum. A different officer with the approval power releases it.</p>', 'Prepare monthly pack', true) : '';
  const packs = table({ caption: 'Monthly packs', attrs: 'data-packs', head: ['Number', 'District', 'Month', 'Status', 'Checksum'], rows: v.packs.map(p => [`<a href="${e(packUrl(p.id))}">${e(p.number)}</a>`, e(districtName(p.scopeJurisdiction)), e(p.month),
    `<span data-pack="${e(p.number)}:${p.status}">${state(p.status)}</span>`, `<code>${e(p.sha256.slice(0, 16))}…</code>`]), empty: 'No packs yet.' });
  const disclosures = table({ caption: 'Disclosures', attrs: 'data-disclosures', head: ['Number', 'District', 'Month', 'Status', 'Suppressed'], rows: v.disclosures.map(d => [`<a href="${e(disclosureUrl(d.id))}">${e(d.number)}</a>`, e(districtName(d.scopeJurisdiction)), e(d.month),
    `<span data-disclosure="${e(d.number)}:${d.status}">${state(d.status)}</span>`, String(d.suppressed)]), empty: 'No disclosures yet.' });
  const start = v.can.review ? form('/v1/oversight/access-reviews', 'access-review-start', hidden('requestKey', key('prv')) + district + '<p class="consequence">Lists every Ministry assignment in the district that can act on, close or export oversight records, with its use from the evidence chain.</p>', 'Start privileged access review', true) : '';
  const reviews = v.reviews.map(r => section(`Privileged access review ${r.number} · ${districtName(r.scopeJurisdiction)} · ${r.status}`, table({ caption: 'Holders', attrs: `data-access-review="${e(r.number)}"`, head: ['Holder', 'Roles', 'Privileges', 'Use in window', 'Findings', 'Decision'],
    rows: r.items.map(i => [e(i.personId), e(i.roles.join(', ')), e(i.privileges.join(', ')), e(Object.entries(i.usage).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'),
      i.findings.length ? `<span data-findings="${e(i.ref)}:${i.findings.length}">${i.findings.map(f => chip(findingLabels[f] ?? f, 'danger')).join(' ')}</span>` : '—',
      i.decision ? `<span data-access-decision="${e(i.ref)}:${i.decision.outcome}">${e(i.decision.outcome)} · ${e(i.decision.by)}</span>` : i.canDecide ? form('/v1/oversight/access-reviews/decide', 'access-review-decide', hidden('review', r.id) + hidden('item', i.ref) +
        select('outcome', 'Outcome', [['retain', 'Retain'], ['removal_recommended', 'Recommend removal']]) + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Record', true) : '—']), empty: 'No privileged holders.' }))).join('');
  const due = v.reviewDue === null ? '' : `<p data-review-due="${v.reviewDue ? 'yes' : 'no'}">${v.reviewDue ? chip('Privileged access review due', 'warn') : chip('Privileged access reviewed within the interval', 'ok')}</p>`;
  return '<p class="note">Monthly oversight packs (sealed counts), public disclosures drawn from released packs, and the review of who holds and uses oversight privileges. Every read and action is recorded.</p>' +
    rules + section('Monthly packs', packs + prepare) + section('Public disclosures', disclosures) + section('Privileged access', due + start) + reviews;
}

export async function oversightPacksPage(svc: OversightPacks, session: string, [b, c]: (string | undefined)[]): Promise<{ main: Panel; drawer?: Panel } | null> {
  const v = await svc.overview(session);
  const main = drawer({ id: 'page-title', title: 'Oversight packs and disclosures', subtitle: `${v.scope.jurisdiction ? districtName(v.scope.jurisdiction) : 'Whole state'} · ${v.today} (IST)`, close: '/ministry/oversight', back: '/ministry/oversight', backLabel: 'Oversight', body: overviewBody(v) });
  if (b === 'packs' && c) {
    const p = await svc.pack(session, c);
    const decide = p.can.decide ? form('/v1/oversight/packs/decide', 'pack-decide', hidden('pack', p.pack.id) + select('outcome', 'Decision', [['approved', 'Release'], ['rejected', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Record decision', true) : '';
    const disclose = p.can.disclose ? form('/v1/oversight/disclosures', 'disclosure-prepare', hidden('pack', p.pack.id) + hidden('requestKey', key('dsc')) + '<p class="consequence">Aggregate counts only; small counts suppressed; a different officer publishes it.</p>', 'Draft public disclosure', true) : '';
    const supersede = p.can.supersede ? form('/v1/oversight/packs', 'pack-supersede', hidden('pack', p.pack.id) + hidden('supersedes', p.pack.id) + hidden('month', p.pack.month) + hidden('jurisdiction', p.pack.scopeJurisdiction) + hidden('requestKey', key('pck')) +
      input('reason', 'Why a corrected pack is needed', 'required minlength="10" maxlength="500"'), 'Prepare corrected pack', true) : '';
    const integrity = `<p data-pack-integrity="${p.integrity.sealed ? 'sealed' : 'broken'}:${p.integrity.drift.length}">${p.integrity.sealed ? chip('Checksum verified', 'ok') : chip('Checksum mismatch', 'danger')} ${p.integrity.drift.length ? chip(`${p.integrity.drift.length} figure(s) differ from the records now`, 'warn') + ' <small>' + e(p.integrity.drift.join(', ')) + '</small>' : 'Records still give the same figures.'}</p>`;
    return { main, drawer: drawer({ id: 'pack', title: `Pack ${p.pack.number}`, subtitle: `${districtName(p.pack.scopeJurisdiction)} · ${p.pack.month} · ${p.pack.status}`, close: packsUrl,
      body: integrity + `<p>SHA-256 <code data-pack-sha>${e(p.pack.sha256)}</code></p>` + (p.pack.supersedes ? `<p>Supersedes ${e(p.pack.supersedes.number)}: ${e(p.pack.supersedes.reason)}</p>` : '') + figuresHtml(p.pack.figures) + decide + disclose + supersede }) };
  }
  if (b === 'disclosures' && c) {
    const d = await svc.disclosure(session, c);
    const decide = d.can.decide ? form('/v1/oversight/disclosures/decide', 'disclosure-decide', hidden('disclosure', d.disclosure.id) + select('outcome', 'Decision', [['approved', 'Publish'], ['rejected', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="500"'), 'Record decision', true) : '';
    const withdraw = d.can.withdraw ? form('/v1/oversight/disclosures/withdraw', 'disclosure-withdraw', hidden('disclosure', d.disclosure.id) + input('note', 'Why it is withdrawn', 'required minlength="10" maxlength="500"'), 'Withdraw', true) : '';
    const link = d.disclosure.status === 'published' ? `<p>Public page: <a data-public-disclosure href="${e(publicDisclosureUrl(d.disclosure.id))}">${e(publicDisclosureUrl(d.disclosure.id))}</a></p>` : '';
    return { main, drawer: drawer({ id: 'disclosure', title: `Disclosure ${d.disclosure.number}`, subtitle: `${districtName(d.disclosure.scopeJurisdiction)} · ${d.disclosure.month} · ${d.disclosure.status}`, close: packsUrl,
      body: link + `<p>From pack ${e(d.disclosure.packNumber)} · ${d.disclosure.suppressed} count(s) suppressed below ${d.disclosure.suppressBelow}</p>` + figuresHtml(d.disclosure.figures) + decide + withdraw }) };
  }
  return b === 'packs' ? { main } : null;
}

// Public page of one disclosure (no session): aggregates only.
export function publicDisclosurePage(d: Awaited<ReturnType<OversightPacks['publicDisclosure']>>) {
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Temple oversight figures</title><link rel="stylesheet" href="/public/grievance.css"></head><body><main class="public">`;
  if (!d) return null;
  if (d.status === 'withdrawn') return head + `<h1>Temple oversight figures ${e(d.number)}</h1><p data-public-disclosure="withdrawn">This disclosure for ${e(d.district)}, ${e(d.month)} was withdrawn on ${e(d.withdrawnOn)}.</p></main></body></html>`;
  return head + `<h1>Temple oversight figures · ${e(d.district)} · ${e(d.month)}</h1><p data-public-disclosure="published">Published ${e(d.publishedOn)} · reference ${e(d.number)}. Counts above zero and below the suppression threshold are shown as "&lt;N".</p>` +
    figuresHtml(d.figures) + `<p><small>SHA-256 ${e(d.sha256)}</small></p></main></body></html>`;
}
