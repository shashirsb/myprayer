// The Funds page (TF-1, src/fund-heads.ts): the temple's funds with their income accounts, boxes, this year's money and state; the Hundi
// administrator's "Propose a new fund", "Change name", "Stop using" and "Use again" drawers; the Executive Officer's approve and send back.
// Forms post through drawer.js (JSON); every rule is in the service.
import { drawer, escapeHtml } from './drawer.ts';
import { chip, table } from './layout.ts';
import { facts, jobCard, money, nameOf, peopleCards, work } from './fund-ux.ts';
import type { People } from './fund-ux.ts';
import type { FundHeads } from './fund-heads.ts';
import type { FundHeadRequest } from './funds-store.ts';

export const fundsListUrl = '/temple/donations/funds';
export const newFundUrl = fundsListUrl + '/new';
export const fundChangeUrl = (id: string, change: 'rename' | 'stop' | 'restart') => fundsListUrl + '/' + encodeURIComponent(id) + '/' + change;
type View = Awaited<ReturnType<FundHeads['view']>>;
type Fund = View['funds'][number];
const e = escapeHtml;
const ist = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '';
const form = (action: string, name: string, fields: string, label: string, secondary = false) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit"${secondary ? ' class="btn-secondary"' : ''}>${e(label)}</button><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const pilotNote = `<p class="note" data-funds-pilot><strong>Pilot values.</strong> The four starter funds and every income account code are not final. The department still has to confirm the fund heads and the chart of accounts (FC-1, FX-1).</p>`;

export function requestWords(r: FundHeadRequest) {
  return r.type === 'add' ? `New fund: ${r.name}` : r.type === 'rename' ? `Change name: ${r.fundName} to ${r.name}` : r.type === 'stop' ? `Stop using: ${r.fundName}` : `Use again: ${r.fundName}`;
}
const statusChip = (f: Fund) => f.pending ? chip(f.pending.type === 'stop' ? 'Stop asked, waiting for EO' : f.pending.type === 'rename' ? 'New name waiting for EO' : 'Use again asked, waiting for EO', 'warn')
  : f.state === 'active' ? chip('In use', 'neutral') : chip('Stopped', 'danger');
const link = (href: string, label: string, data: string) => `<a href="${e(href)}" data-opens-drawer data-${data}>${e(label)}</a>`;

export function fundsPage(v: View, templeName: string, people: People, extra = '') {
  const can = v.can;
  const eoCards = peopleCards(people, ['executive-officer'], 'Who decides');
  const rows = v.funds.map(f => [
    `<b>${e(f.name)}</b><br><small>${e(f.purpose)}${f.kind === 'general' ? ' · cannot be stopped' : ''}</small>`,
    e(f.incomeCode), String(f.boxes), money(f.yearMinor), statusChip(f),
    !can.propose || f.pending ? (f.pending && f.pending.requestedBy === v.personId ? withdrawForm(f.pending) : '') :
      [link(fundChangeUrl(f.id, 'rename'), 'Change name', 'fund-rename'), f.kind !== 'general' && f.state === 'active' ? link(fundChangeUrl(f.id, 'stop'), 'Stop using', 'fund-stop') : '',
        f.state === 'stopped' ? link(fundChangeUrl(f.id, 'restart'), 'Use again', 'fund-restart') : ''].filter(Boolean).join(' · '),
  ]);
  for (const r of v.pendingAdds) rows.push([`<b>${e(r.name ?? '')}</b><br><small>${e(r.purpose ?? '')} · asked by ${e(nameOf(people, r.requestedBy))}, ${e(ist(r.requestedAt))}</small>`,
    e(r.incomeCode ?? ''), '–', '–', chip('New fund, waiting for EO', 'warn'), r.requestedBy === v.personId ? withdrawForm(r) : '']);
  const waiting = v.requests.filter(r => r.status === 'pending');
  const decide = can.decide ? waiting.filter(r => r.requestedBy !== v.personId) : [];
  const decisions = decide.length ? `<div class="fund-decide" data-fund-decisions>${decide.map(r => decisionCard(r, people)).join('')}</div>` : '';
  const done = v.requests.filter(r => r.status !== 'pending').slice(0, 20).map(r => [e(requestWords(r)), e(nameOf(people, r.requestedBy)), e(ist(r.requestedAt)),
    r.status === 'approved' ? (r.eoOwn ? 'Approved (the EO asked)' : 'Approved by ' + e(nameOf(people, r.decidedBy))) : r.status === 'returned' ? 'Sent back: ' + e(r.decisionNote ?? '') : 'Withdrawn']);
  const actions = can.propose ? `<a class="button" data-opens-drawer data-fund-propose href="${newFundUrl}">Propose a new fund</a>` : '';
  return drawer({ id: 'page-title', title: 'Funds', subtitle: templeName + ' · where the money from boxes and donations goes', close: '/temple', back: '/temple/donations', backLabel: 'Donations', actions,
    body: work(decisions +
      `<p class="fund-lead">Each fund has its own income account in the books. ${can.decide ? 'The Hundi administrator proposes funds; you approve them before staff can pick them. A fund you add yourself is in use at once.' : can.propose ? 'You propose a fund; the Executive Officer approves it before staff can pick it.' : 'The Hundi administrator proposes funds and the Executive Officer approves them.'}</p>` +
      (can.propose && !can.decide ? eoCards : '') +
      table({ caption: 'Funds', head: ['Fund', 'Income account', 'Boxes', 'This year (' + v.financialYear + ')', 'Status', ''], rows, numeric: [2, 3], empty: 'No funds.', attrs: 'data-funds-list' }) +
      extra + pilotNote +
      (done.length ? `<details class="path-more fund-more"><summary>Earlier fund changes</summary><div class="path-more-body">` +
        table({ caption: 'Earlier fund changes', head: ['Change', 'Asked by', 'When', 'Result'], rows: done, empty: 'None yet.', attrs: 'data-fund-history' }) + `</div></details>` : '')) });
}
function withdrawForm(r: FundHeadRequest) {
  return form('/v1/funds/heads/withdraw', 'fund-withdraw', hidden('request', r.id), 'Withdraw', true);
}
function decisionCard(r: FundHeadRequest, people: People) {
  const lines: [string, string][] = [...(r.purpose ? [['For', e(r.purpose)] as [string, string]] : []),
    ...(r.incomeCode ? [['Income account', e(r.incomeCode) + ' (pilot code)'] as [string, string]] : []), ...(r.reason ? [['Reason given', e(r.reason)] as [string, string]] : []),
    ['Asked by', e(nameOf(people, r.requestedBy)) + ' · ' + e(ist(r.requestedAt))]];
  const effect = r.type === 'stop' ? 'Staff can no longer pick this fund. Receipts and counts already recorded keep it. Boxes still pointing to it must be moved first.'
    : r.type === 'add' ? 'The fund appears in Register a box, Record a donation, online giving and reports.' : r.type === 'rename' ? 'New receipts show the new name. Old receipts keep the name they were printed with.' : 'Staff can pick this fund again.';
  return jobCard({ kicker: 'Waiting for you', title: e(requestWords(r)), lead: e(effect), tone: 'now', attrs: `data-fund-request="${e(r.id)}" id="approval-${e(r.id)}"`,
    act: `<p data-fund-facts>${lines.map(([k, v]) => `<b>${e(k)}:</b> ${v}`).join('<br>')}</p>` + form('/v1/funds/heads/decide', 'fund-approve', hidden('request', r.id) + hidden('outcome', 'approve'), r.type === 'stop' ? 'Approve stop' : r.type === 'add' ? 'Approve fund' : 'Approve') +
      form('/v1/funds/heads/decide', 'fund-send-back', hidden('request', r.id) + hidden('outcome', 'send_back') + `<label>Reason for sending back <input name="note" required minlength="3" maxlength="300"></label>`, 'Send back with reason', true) });
}

export function newFundDrawer(v: View, people: People) {
  return drawer({ id: 'fund-new-title', title: 'Propose a new fund', subtitle: v.can.decide ? 'You are the Executive Officer: the fund is in use as soon as you save it' : 'The fund cannot be used until the Executive Officer approves it', close: fundsListUrl,
    body: work(form('/v1/funds/heads', 'fund-propose', hidden('type', 'add') +
      `<div class="work-a"><label>Fund name <input name="name" required minlength="3" maxlength="60" autocomplete="off" placeholder="For example: Vidya fund"></label><small>Shown to counter staff and on receipts. Must differ from other funds.</small>` +
      `<label>What is it for? <input name="purpose" required minlength="3" maxlength="160" placeholder="For example: Veda pathashala students"></label></div>` +
      `<div class="work-b"><label>Income account code <input name="incomeCode" required pattern="[0-9A-Za-z\\-]{2,12}" maxlength="12" value="${e(v.suggestedCode)}" autocomplete="off" spellcheck="false"></label>` +
      `<small>We filled in the next free code. It must not match another account. Pilot code: the accounts office still has to confirm it.</small>` +
      (v.can.decide ? '' : peopleCards(people, ['executive-officer'], 'Who decides')) + `</div>`, v.can.decide ? 'Save the fund' : 'Send to EO for approval')) });
}
export function fundChangeDrawer(v: View, fund: Fund, change: 'rename' | 'stop' | 'restart', people: People) {
  const eo = v.can.decide, send = eo ? 'Save' : 'Send to EO for approval';
  const title = change === 'rename' ? 'Change the name of ' + fund.name : change === 'stop' ? 'Stop using ' + fund.name : 'Use ' + fund.name + ' again';
  const fields = change === 'rename'
    ? `<label>New name <input name="name" required minlength="3" maxlength="60" value="${e(fund.name)}" autocomplete="off"></label><small>Receipts already printed keep the old name.</small>`
    : change === 'stop'
      ? (fund.boxes ? `<p class="note" data-fund-has-boxes><strong>${fund.boxes} box${fund.boxes > 1 ? 'es' : ''} still put${fund.boxes > 1 ? '' : 's'} money in this fund.</strong> Point ${fund.boxes > 1 ? 'them' : 'it'} to another fund on the Hundi counting page first, or the stop cannot be approved.</p>` : '') +
        `<label>Why stop it? <input name="reason" required minlength="5" maxlength="300"></label><small>Staff can no longer pick it. Receipts and counts already recorded keep this fund, and its income account stays in the books.</small>`
      : `<label>Why use it again? (optional) <input name="reason" maxlength="300"></label>`;
  return drawer({ id: 'fund-change-title', title, subtitle: fund.purpose, close: fundsListUrl,
    body: work((() => {
      const inner = hidden('type', change) + hidden('fund', fund.id) + `<div class="work-a">${fields}</div><div class="work-b">` +
        facts([['Income account', e(fund.incomeCode)], ['Boxes', String(fund.boxes)]]) + (eo ? '' : peopleCards(people, ['executive-officer'], 'Who decides')) + `</div>`;
      return change === 'rename' ? form('/v1/funds/heads', 'fund-rename', inner, send) : change === 'stop' ? form('/v1/funds/heads', 'fund-stop', inner, eo ? send : 'Ask EO to stop it')
        : form('/v1/funds/heads', 'fund-restart', inner, send);
    })()) });
}
