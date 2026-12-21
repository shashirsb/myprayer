import { itmsIdentity, templeIdentifier } from './temple-profile.ts';
import { orderFieldset } from './authority-order.ts';
import { drawer, escapeHtml } from './drawer.ts';
import { amendmentSummary, serviceKinds } from './registry.ts';
import type { ModuleState, RegistryChange, TempleRecord, TicketingSettings } from './registry.ts';
import { chip, table } from './layout.ts';
import { ministryProfileUrl } from './temple-profile-view.ts';
import { ministryTicketingCard, pathCard, personCard, roleEmptyCard, ticketingStops } from './eticket-path.ts';
import type { TicketingRequest } from './eticket-path.ts';
import { moduleRequestForm } from './module-path.ts';
import { randomUUID } from 'node:crypto';
import type { People } from './eticket-path.ts';

export const registryUrl = '/ministry/registry';
export const entryUrl = (id: string) => registryUrl + '/temples/' + encodeURIComponent(id);
export const changeUrl = (id: string) => registryUrl + '/changes/' + encodeURIComponent(id);
export const templeSettingsUrl = '/temple/settings';
const catalogueUrl = '/temple/catalogue';
const reasonField = '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>';
const form = (endpoint: string, fields: string, label: string, name = '') =>
  `<form data-drawer-form${name ? ` data-form="${name}"` : ''} action="/v1/registry/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
export const stateLabel: Record<string, string> = {
  not_requested: 'Not requested', requested: 'Asked to open', configuring: 'Setup open (not selling yet)', awaiting_approval: 'Waiting for switch-on',
  active: 'On', suspended: 'Suspended', retired: 'Retired', none: 'Not registered',
  disabled: 'Not requested', setup: 'Setup open (not selling yet)', live: 'On',
};
export const describeSettings = (settings: TicketingSettings) =>
  `${stateLabel[settings.state] ?? settings.state}${settings.kinds.length ? ' · ' + settings.kinds.join(', ') : ''}`;
const ministryTargets: Record<string, ModuleState[]> = {
  not_requested: ['configuring', 'retired'], requested: ['configuring', 'retired'], configuring: ['active', 'retired'], awaiting_approval: [],
  active: ['suspended', 'retired'], suspended: ['active', 'configuring', 'retired'], retired: ['configuring'],
};
const kindBoxes = (current: readonly string[]) => serviceKinds.map(kind =>
  `<label class="check"><input type="checkbox" name="${kind}"${current.includes(kind) ? ' checked' : ''}> ${kind === 'darshan' ? 'Darshan' : 'Seva'}</label>`).join('');
const outcomeLabel = { pending: 'Awaiting decision', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn', returned: 'Returned for correction' } as const;
const kindLabel = { administrator: 'Pilot tariff administrator appointment', officer: 'First executive officer appointment', onboard: 'Onboarding', ticketing: 'Ministry module change', activation: 'Temple activation request', amendment: 'Change of temple details' } as const;

function profileFacts(profile: TempleRecord | NonNullable<RegistryChange['proposed']['profile']>) {
  if (!profile.temple_id) return '';
  const fields = { 'Temple ID': profile.temple_id, 'State code': profile.state, 'ITMS code': profile.itms,
    'Source provider': profile.source_system?.provider, 'Source TID': String(profile.source_system?.internal_tid), 'Muzrai grade': profile.source_system?.muzrai_grade,
    'Source URL': profile.source_system?.source_url, 'Official English name': profile.names?.official_en, 'Official Kannada name': profile.names?.official_kn,
    'Main swamy': profile.names?.main_swamy_en, 'Deity': profile.names?.main_deity_normalized, 'Aliases': profile.names?.aliases.join(', '),
    'State': profile.location?.state, 'District': profile.location?.district, 'Taluk': profile.location?.taluk, 'Revenue village': profile.location?.revenue_village,
    'Verified address': profile.location?.address_verified, 'ITMS address': profile.location?.address_raw_itms, 'PIN code': profile.location?.pincode,
    'Darshan hours (IST)': profile.timings?.map(t => t.session + ' ' + t.open + '–' + t.close).join(', '), 'Landline': profile.contact?.landline };
  return '<dl>' + Object.entries(fields).map(([k,v]) => '<dt>' + k + '</dt><dd>' + escapeHtml(v || '—') + '</dd>').join('') + '</dl>';
}
function changeSection(change: RegistryChange, options: { decide?: boolean; withdraw?: boolean }) {
  const before = change.before ? describeSettings(change.before.ticketing) : 'No registry record';
  const after = change.kind === 'amendment' ? 'Change: ' + amendmentSummary(change.proposed.amendment).join(', ') : change.kind === 'administrator' ? 'Tariff administrator: ' + change.proposed.nominee + ' · approval authority up to ₹' + (change.proposed.approvalLimitMinor! / 100).toFixed(2) + ' · until ' + change.proposed.authorityEnds : change.kind === 'officer' ? (change.proposed.replaces ? 'Replacement executive officer: ' + change.proposed.nominee + ' (replaces ' + change.proposed.replaces + ')' : 'Executive officer: ' + change.proposed.nominee) : change.kind === 'onboard' ? `New temple "${change.proposed.name}" · ${describeSettings(change.proposed.ticketing)}` : describeSettings(change.proposed.ticketing);
  const decision = change.decision ? `<dt>${escapeHtml(outcomeLabel[change.decision.outcome])} by</dt><dd>${escapeHtml(change.decision.by)}</dd>` +
    `<dt>Reason</dt><dd>${escapeHtml(change.decision.reason)}</dd>` + (change.decision.authorityReference ? `<dt>Authority</dt><dd>${escapeHtml(change.decision.authorityReference)}</dd>` : '') +
    (change.kind === 'officer' && change.status === 'approved' ? `<dt>EO decision order</dt><dd data-eo-order>${change.decision.order ? escapeHtml(change.decision.order.reference + ' · until ' + change.decision.order.validUntil.slice(0, 10) +
      (change.decision.order.maximumAmountMinor !== undefined ? ' · up to ₹' + (change.decision.order.maximumAmountMinor / 100).toLocaleString('en-IN') + ' per decision' : ' · no amount limit')) : 'None recorded: the EO cannot approve anything yet'}</dd>` : '') : '';
  const pending = change.status === 'pending';
  // An EO appointment carries the department's order for the EO's decisions; without one the EO can set up and hire but approves nothing.
  const orderFields = change.kind === 'officer' ? orderFieldset('Department order for the EO\'s decisions',
    'The EO becomes the temple\'s final approver: prices, policies, purchases, leases, refunds and adjustments, room blocks, ticket exceptions, staff roles and tender awards. ' +
    'Enter the government order that gives this authority. Leave all three empty if there is no order yet: the EO can then set up and hire, but every approval waits until the order is recorded.') : '';
  const controls = (pending && options.decide ? form('changes/approve', hidden('change', change.id) + orderFields + reasonField, 'Approve', 'approve') +
    form('changes/reject', hidden('change', change.id) + reasonField, 'Reject', 'reject') : '') +
    (pending && options.withdraw ? form('changes/withdraw', hidden('change', change.id) + reasonField, 'Withdraw', 'withdraw') : '');
  return `<section class="registry-change" data-change-status="${change.status}"><h3>${kindLabel[change.kind]} · ${outcomeLabel[change.status]}</h3><dl>` +
    `<dt>Before</dt><dd>${escapeHtml(before)}</dd><dt>After</dt><dd>${escapeHtml(after)}</dd>` +
    `<dt>Proposed by</dt><dd>${escapeHtml(change.proposedBy)}</dd><dt>Proposed at</dt><dd>${escapeHtml(change.proposedAt)}</dd>` +
    `<dt>Proposal reason</dt><dd>${escapeHtml(change.reason)}</dd>${decision}</dl>${change.proposed.profile ? profileFacts(change.proposed.profile) : ''}${controls}</section>`;
}
function facts(temple: TempleRecord) {
  const external = temple.externalIds.length ? temple.externalIds.map(e => `${e.scheme}: ${e.value}`).join(', ') : 'None';
  return `<dl class="registry-facts"><dt>Registry code</dt><dd><code data-registry-code>${escapeHtml(temple.registryCode)}</code></dd>` +
    `<dt>Internal ID</dt><dd><code>${escapeHtml(temple.id)}</code></dd><dt>External IDs</dt><dd>${escapeHtml(external)}</dd>` +
    `<dt>Jurisdiction</dt><dd>${escapeHtml(temple.jurisdiction)}</dd><dt>State scope</dt><dd>${escapeHtml(temple.stateScope)}</dd>` +
    `<dt>E-ticketing</dt><dd data-ticketing-state="${escapeHtml(temple.ticketing.state)}">${escapeHtml(describeSettings(temple.ticketing))}</dd>` +
    `<dt>Record version</dt><dd>${temple.version}</dd><dt>Record origin</dt><dd>${escapeHtml(temple.origin)}</dd></dl>`;
}

export function officerHandoffText(temple: TempleRecord, sole = false) {
  if (temple.origin !== 'onboarding' || temple.ticketing.state !== 'not_requested') return '';
  return [
    'Executive officer setup for ' + temple.name,
    ...(itmsIdentity(temple).temple_id ? ['Temple ID: ' + temple.temple_id] : []),
    'Registry code: ' + temple.registryCode,
    'Internal temple ID: ' + temple.id,
    'Jurisdiction: ' + temple.jurisdiction,
    'State scope: ' + temple.stateScope,
    ...(sole ? [
      'The District Commissioner is the only Ministry officer: he adds the officer, nominates them and approves the appointment with the department order. Each step is recorded in the audit.',
      'After approval, the officer signs in with the sign-in name and temporary password given privately, passes the photo check and opens this temple\'s workspace.',
      'Nothing is open yet. The officer asks to open each service from Modules; the District Commissioner decides each request.',
    ] : [
      'A registry operator nominates an existing staff member on the temple record. A different registry approver reviews the appointment.',
      'After approval, the officer signs in, chooses the Executive officer assignment for this temple, opens Temple registry and modules, and selects Request e-ticketing.',
    ]),
  ].join('\n');
}

function officerHandoff(temple: TempleRecord, sole = false) {
  const note = officerHandoffText(temple, sole);
  if (!note) return '';
  return '<section><h3>Set up the executive officer</h3>' +
    '<p>Keep the temple details and appointment instructions for the officer.</p>' +
    `<a download="${escapeHtml(temple.id)}-officer-handoff.txt" href="${entryUrl(temple.id)}?download=officer-handoff">Download officer handoff</a><details><summary>Read handoff here</summary><pre>${escapeHtml(note)}</pre></details>` +
    '<p>Once assigned, the officer can <a href="/staff/sign-in?manage">choose their temple assignment</a> and open Temple registry and modules to request e-ticketing.</p></section>';
}

export function ministryRegistryDrawer(options: {
  permissions: string[]; view: string | null; temples: TempleRecord[]; pending: RegistryChange[]; jurisdictions: string[]; scopeLabel: string;
  temple?: { temple: TempleRecord; changes: RegistryChange[] }; change?: RegistryChange;
  // The people on the path (src/eticket-path.ts) and the viewer, for the request card on a temple's page.
  people?: People; personId?: string; sole?: boolean;
}) {
  const { permissions, view, temples, pending, jurisdictions, scopeLabel, temple, change, people, personId, sole } = options;
  const propose = permissions.includes('registry.propose');
  const decide = permissions.includes('registry.approve');
  const close = registryUrl;
  if (change) {
    return drawer({ id: 'registry-title', title: 'Onboarding ' + change.templeId, subtitle: change.jurisdiction, close, back: registryUrl, backLabel: 'Temple registry',
      body: `<dl class="registry-facts"><dt>Internal ID</dt><dd><code>${escapeHtml(change.templeId)}</code></dd></dl>` + changeSection(change, { decide, withdraw: propose }) });
  }
  if (temple) {
    const open = temple.changes.some(item => item.status === 'pending');
    const current = temple.temple.ticketing;
    const targets = [...(['configuring', 'active', 'suspended'].includes(current.state) ? [current.state] : []), ...(ministryTargets[current.state] ?? [])];
    const select = targets.map(value => `<option value="${value}"${value === current.state ? ' selected' : ''}>${escapeHtml(stateLabel[value])}</option>`).join('');
    const proposal = propose && !open && targets.length ? '<h3>Propose module change</h3>' + form('changes', hidden('temple', temple.temple.id) +
      `<label>Module state <select name="state">${select}</select></label><fieldset><legend>Service types offered</legend>${kindBoxes(current.kinds)}</fieldset>` + reasonField, 'Submit change', 'propose')
      : propose && open ? '<p class="note">A change is awaiting a decision. A new change can be proposed after it is decided or withdrawn.</p>' : '';
    let appointment = '';
    if (temple.temple.origin === 'onboarding') {
      if (temple.temple.firstOfficer) {
        appointment = '<p>Appointed executive officer: ' + escapeHtml(temple.temple.firstOfficer) + '</p>' +
          ((temple.temple.formerOfficers ?? []).length ? '<p data-former-officers>Earlier executive officers: ' + (temple.temple.formerOfficers ?? []).map(f => escapeHtml(f.personId) + ' (until ' + escapeHtml(f.endedAt.slice(0, 10)) + ')').join(', ') + '. Their past decisions keep their names.</p>' : '');
        if (propose && !open) appointment += '<details data-replace-officer><summary>Replace the executive officer</summary>' +
          '<p class="hint">The post belongs to the temple, not to the person. When this is approved the outgoing officer\'s seat and sessions end, the new officer takes the post, and every waiting request goes to the new officer. Add the new person first if they have no sign-in yet.</p>' +
          `<form data-drawer-form data-form="officer-person-replace-add" action="/v1/staff/accounts" method="post">${hidden('temple', temple.temple.id)}${hidden('replace', '1')}` +
          '<label>Full name <input name="name" required minlength="3" maxlength="80" autocomplete="off"></label>' +
          '<label>Sign-in name <input name="login" required pattern="[a-z0-9][a-z0-9._\\-]{2,59}" maxlength="60" autocomplete="off" spellcheck="false"></label>' +
          '<label>Temporary password <input type="password" name="password" required minlength="15" maxlength="256" autocomplete="new-password"></label>' +
          '<label>Photo enrollment reference <input name="enrollment" required pattern="[A-Za-z0-9_\\-]{6,120}" maxlength="120" autocomplete="off" spellcheck="false"></label>' +
          '<button type="submit">Add person</button><p role="alert" data-form-error></p></form>' +
          form('officer', hidden('temple', temple.temple.id) + hidden('replace', '1') +
          '<label>New officer sign-in name (person ID) <input name="nominee" required maxlength="120" autocomplete="off" spellcheck="false"></label>' + reasonField, 'Submit replacement') + '</details>';
      }
      else if (propose && !open) appointment = '<h3>Nominate the first executive officer</h3>' +
        '<ol class="steps"><li>If the officer has no mytemple sign-in yet, add them below. They get no access until the nomination is approved.</li>' +
        (sole ? '<li>Enter their sign-in name as the nominee and submit. You then approve it yourself with the department order: you are the only Ministry officer, and both steps are recorded in the audit.</li></ol>'
          : '<li>Enter their sign-in name as the nominee and submit. A different registry approver decides.</li></ol>') +
        '<details data-add-officer><summary>Add a new person as the officer</summary>' +
        `<form data-drawer-form data-form="officer-person-add" action="/v1/staff/accounts" method="post">${hidden('temple', temple.temple.id)}` +
        '<label>Full name <input name="name" required minlength="3" maxlength="80" autocomplete="off"></label>' +
        '<label>Sign-in name <input name="login" required pattern="[a-z0-9][a-z0-9._\\-]{2,59}" maxlength="60" autocomplete="off" spellcheck="false" aria-describedby="officer-login-help"></label>' +
        '<p class="hint" id="officer-login-help">Lowercase letters, numbers, dot, dash or underscore. This is also their person ID.</p>' +
        '<label>Temporary password <input type="password" name="password" required minlength="15" maxlength="256" autocomplete="new-password"></label>' +
        '<p class="hint">At least 15 characters. Give it to the officer privately; they also pass the photo check at sign-in.</p>' +
        '<label>Mobile (optional) <input name="mobile" inputmode="numeric" pattern="[6-9][0-9]{9}" maxlength="10" autocomplete="off"></label>' +
        '<p class="hint">Ten digits. Colleagues and the Ministry use it to call the officer.</p>' +
        '<label>E-mail (optional) <input name="email" type="email" maxlength="120" autocomplete="off"></label>' +
        '<label>Photo enrollment reference <input name="enrollment" required pattern="[A-Za-z0-9_\\-]{6,120}" maxlength="120" autocomplete="off" spellcheck="false"></label>' +
        '<p class="hint">From the photo enrollment desk, after it takes the officer\'s reference photos. The officer cannot sign in without it.</p>' +
        '<button type="submit">Add person</button><p role="alert" data-form-error></p></form></details>' +
        form('officer', hidden('temple', temple.temple.id) +
        '<label>Nominee sign-in name (person ID) <input name="nominee" required maxlength="120" autocomplete="off" spellcheck="false"></label>' + reasonField, 'Submit nomination');
      else if (!open) appointment = '<p>A registry operator can nominate the first executive officer here. A separate registry approver reviews the nomination.</p>';
    }
    if (temple.temple.id === 'lotus' && temple.temple.firstOfficer) {
      if (temple.temple.tariffAdministrator) appointment += '<p>Appointed tariff administrator: ' + escapeHtml(temple.temple.tariffAdministrator) + '</p>';
      else if (propose && !open) appointment += '<h3>Nominate a pilot tariff administrator</h3><p>Each offering has its own tariff. The Lotus pilot administrator can approve up to ₹500 per ticket.</p>' +
        form('administrator', hidden('temple', temple.temple.id) + '<label>Existing staff person ID <input name="nominee" required maxlength="120"></label>' +
          '<label>Last day of appointment (IST) <input name="until" type="date" required></label>' + reasonField, 'Submit administrator nomination');
    }
    const history = temple.changes.length ? temple.changes.map(item => changeSection(item, { decide, withdraw: propose && item.kind !== 'activation' })).join('') : '<p>No registry changes yet.</p>';
    // The e-ticketing request leads the page as one card with the one action the viewer takes. Everything that stood on the page before
    // (facts, profile, the general module-change form and the full change history, with their approve, reject and withdraw forms) is kept
    // under "More details". The first-officer appointment stays in view: it is the first thing a new temple needs.
    const card = people ? ministryTicketingCard(temple.temple, temple.changes, people, { propose, decide, personId: personId ?? '', sole }) : '';
    const profileLink = `<p><a data-temple-details-link href="${ministryProfileUrl(temple.temple.id)}">Temple details: change, documents and previous versions</a></p>`;
    const details = profileLink + facts(temple.temple) + profileFacts(temple.temple) + officerHandoff(temple.temple, !!sole) + proposal + '<h3>Change history</h3>' + history;
    const body = card ? profileLink + card + appointment + `<details class="path-more"><summary>More details: registry record, other changes and history</summary>${details}</details>`
      : profileLink + facts(temple.temple) + profileFacts(temple.temple) + appointment + officerHandoff(temple.temple, !!sole) + proposal + '<h3>Change history</h3>' + history;
    return drawer({ id: 'registry-title', title: temple.temple.name, subtitle: `${templeIdentifier({ registryCode: temple.temple.registryCode, ...itmsIdentity(temple.temple) })} · ${temple.temple.jurisdiction}`, close, back: registryUrl, backLabel: 'Temple registry',
      status: card ? `<span class="chip chip-${temple.temple.ticketing.state === 'active' ? 'ok' : 'neutral'}">E-ticketing: ${escapeHtml(stateLabel[temple.temple.ticketing.state] ?? temple.temple.ticketing.state)}</span>` : undefined,
      body });
  }
  if (view === 'onboard') {
    if (!propose) return null;
    // Same fields, names and rules as before; grouped into three steps on one page, with an example under each hard field and the
    // optional ones folded away. The registry approver who decides next is named with a phone (read-only roster lookup).
    const choices = jurisdictions.map(j => `<option value="${escapeHtml(j)}">${escapeHtml(j)}</option>`).join('');
    const field = (key: string, label: string, hint: string, extra = '') => `<label>${label} <input name="${key}" required${extra}><small class="field-hint">${hint}</small></label>`;
    const fields = '<fieldset class="onboard-step"><legend><span class="ap-num">1</span> The temple</legend>' +
      '<label>Official English name <input name="name" maxlength="120" required><small class="field-hint">As written in ITMS, for example Sri Vishnuvardhana Temple</small></label>' +
      field('official_kn', 'Official Kannada name', 'As written in ITMS') +
      '<label>ITMS code <input name="itms" placeholder="TM000020" pattern="TM[0-9]{6}" required><small class="field-hint">TM and six digits, for example TM000020</small></label>' +
      field('internal_tid', 'ITMS internal TID', 'Numbers only, from the ITMS page address') +
      field('source_url', 'ITMS source URL', 'The ITMS page for this temple, starting https://itms.kar.nic.in/') +
      field('muzrai_grade', 'Muzrai grade', 'For example A, B or C') +
      field('main_deity_normalized', 'Normalized deity name', 'For example Vishnu') +
      field('main_swamy_en', 'Main swamy name in English', 'As written in ITMS') + '</fieldset>' +
      '<fieldset class="onboard-step"><legend><span class="ap-num">2</span> Where it is</legend>' +
      `<label>District office (jurisdiction) <select name="jurisdiction">${choices}</select><small class="field-hint">The district that will look after this temple</small></label>` +
      field('district', 'District', 'District name') + field('taluk', 'Taluk', 'Taluk name') + field('revenue_village', 'Revenue village', 'Village name') +
      field('address_verified', 'Verified postal address', 'The address you checked') + field('address_raw_itms', 'Address as recorded in ITMS', 'Copy it exactly from ITMS') +
      field('pincode', 'PIN code', 'Six digits') + '</fieldset>' +
      '<details class="onboard-step onboard-optional"><summary><span class="ap-num">3</span> Other details (optional)</summary>' +
      '<label>Darshan hours (IST, optional; one session | opening HH:MM | closing HH:MM per line)<textarea data-rows="timings" name="timings"></textarea><small class="field-hint">For example: Morning | 06:00 | 12:00</small></label>' +
      '<label>Other names (aliases, comma-separated, optional) <input data-rows="aliases" name="aliases"></label><label>Landline (optional) <input name="landline" type="tel"></label>' +
      '<label>Existing government code (optional) <input name="governmentCode" maxlength="40"></label>' +
      '<label>Internal temple ID (optional; defaults to the state and ITMS code) <input name="id" maxlength="64" pattern="[a-z0-9][a-z0-9\\-]{1,62}[a-z0-9]"></label>' +
      '<label>State code <input name="state" value="KAR" readonly></label></details>' + reasonField;
    const body = form('temples', fields, 'Send for approval', 'onboard');
    const approvers = people?.['registry-approver'] ?? [];
    const next = '<div class="onboard-next"><h3>What happens next</h3>' + (sole
      ? '<p>You are the only Ministry officer, so you decide this yourself. After you send it, the next page shows every detail again for you to check, with an Approve and a Reject button. Sending and approving are two separate steps and both are recorded in the audit. The temple gets its registry code only when you approve.</p>'
      : '<p>The registry approver checks the details and approves. The temple then gets its public registry code and appears in the registry. You cannot approve your own onboarding.</p>') +
      (sole ? '</div>' : `<div class="path-people">${approvers.length ? approvers.slice(0, 2).map(p => personCard(p, 'registry-approver', 'Goes to')).join('') : roleEmptyCard('registry-approver', 'Goes to')}</div></div>`);
    return drawer({ id: 'registry-title', title: 'Onboard a temple', subtitle: 'Add a new temple to the Ministry registry', close, back: registryUrl, backLabel: 'Temple registry',
      body: '<p class="task-start">Keep the temple\'s ITMS page open. Fill the two steps below; step 3 is optional.</p>' + body + (people ? next : '') });
  }
  if (view) return null;
  const stateTone = (state: string) => state === 'active' ? 'ok' as const : state === 'suspended' || state === 'retired' ? 'danger' as const : state === 'awaiting_approval' ? 'warn' as const : 'neutral' as const;
  const list = table({ caption: 'Temples in scope', head: ['Temple', 'Temple ID or registry code', 'Jurisdiction', 'E-ticketing', 'Service types'], empty: 'No temples are registered in this scope.', attrs: 'data-registry-temples',
    rows: temples.map(t => [`<a href="${escapeHtml(entryUrl(t.id))}">${escapeHtml(t.name)}</a>`, `<code>${escapeHtml(templeIdentifier({ registryCode: t.registryCode, ...itmsIdentity(t) }))}</code>`, escapeHtml(t.jurisdiction),
      chip(stateLabel[t.ticketing.state] ?? t.ticketing.state, stateTone(t.ticketing.state)), escapeHtml(t.ticketing.kinds.join(', ') || '—')]) });
  const onboarding = pending.filter(c => c.kind === 'onboard');
  const decisions = pending.filter(c => c.kind !== 'onboard');
  const waiting = '<section class="section"><div class="section-head"><h2>Awaiting a decision</h2></div>' +
    table({ caption: 'Registry changes awaiting a decision', head: ['Change', 'Temple', 'Proposed', 'Proposed by'], empty: 'Nothing is awaiting a decision.', attrs: 'data-registry-pending',
      rows: [...onboarding.map(c => [`<a href="${escapeHtml(changeUrl(c.id))}">Onboarding</a>`, escapeHtml(c.proposed.name ?? c.templeId), escapeHtml(describeSettings(c.proposed.ticketing)), escapeHtml(c.proposedBy)]),
        ...decisions.map(c => [`<a href="${escapeHtml(c.kind === 'amendment' ? ministryProfileUrl(c.templeId) : entryUrl(c.templeId))}">${escapeHtml(kindLabel[c.kind])}</a>`, escapeHtml(temples.find(t => t.id === c.templeId)?.name ?? c.templeId), escapeHtml(c.kind === 'amendment' ? amendmentSummary(c.proposed.amendment).join(', ') : c.proposed.nominee ?? describeSettings(c.proposed.ticketing)), escapeHtml(c.proposedBy)])] }) + '</section>';
  return drawer({ id: 'registry-title', title: 'Temple registry', subtitle: 'Temples the Ministry looks after', close: '/ministry',
    actions: propose ? `<a class="btn" href="${registryUrl}/onboard">Onboard a temple</a>` : '',
    body: '<section class="section"><div class="section-head"><h2>Temples</h2></div>' + list + '</section>' + waiting });
}

// Temple-side page: own temple only. The Executive Officer's "Open e-ticketing" path: the same request, setup and submit forms as before
// (same endpoints, same fields), one stop at a time, with the people who act next. Only an independent Ministry approval makes the module active.
// `people`: role holders for the stops (src/eticket-path.ts); `staff`: role counts for the last stop; `viewer`: the viewer's role and EO authority.
export function templeSettingsDrawer(temple: TempleRecord, changes: RegistryChange[], permissions: string[],
  options: { people?: People; staff?: Record<string, number> | null; viewer?: { role: string; eoFinal?: boolean }; request?: TicketingRequest; counters?: number | null } = {}) {
  const selector = permissions.includes('registry.module.request');
  const { state, kinds } = temple.ticketing;
  const viewer = options.viewer ?? { role: selector ? 'executive-officer' : 'staff' };
  const people = options.people ?? {};
  const stops = ticketingStops(temple, changes, viewer, options.staff, options.request ?? null, options.counters);
  // MA-1: the request goes to the Executive Officer, then the District Commissioner (src/module-catalogue.ts).
  const forms = selector ? { request: moduleRequestForm('ticketing', 'e-tickets', 'tk-' + randomUUID()) } : {};
  // Kept from the old page: the setup form (service types) while the request is open, and the change history with its withdraw form.
  const setup = '';
  void kinds;
  const history = changes.slice(0, 8).map(c => changeSection(c, { withdraw: selector && c.kind === 'activation' })).join('');
  const more = (itmsIdentity(temple).temple_id ? '<p>Temple ID <strong>' + escapeHtml(temple.temple_id!) + '</strong></p>' : '') + facts(temple) + setup +
    '<h3>Recent changes</h3>' + (history || '<p>No registry changes yet.</p>');
  const status = `<span class="chip chip-${state === 'active' ? 'ok' : state === 'not_requested' ? 'neutral' : 'warn'}">${escapeHtml(stateLabel[state] ?? state)}</span>`;
  return drawer({ id: 'registry-title', title: 'Open e-tickets', subtitle: temple.name, status, close: '/temple', back: catalogueUrl, backLabel: 'Tickets and prices',
    body: pathCard(stops, people, { forms, more, moreLabel: 'More details: registry record, services and recent changes' }) });
}
