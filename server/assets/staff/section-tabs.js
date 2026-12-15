// Use the authorized, rendered view. A filtered row contributes to at most one count.
// Domain flags take precedence over historical warning badges, such as a resolved late report.
export function needsAttention(row) {
  const explicit = row.querySelector('[data-tab-attention]');
  if (explicit) return explicit.dataset.tabAttention === 'true';
  if (row.querySelector('form:is([data-form*="approve"],[data-form*="reject"],[data-form*="decide"],[data-form*="review"]) button[type=submit]:enabled')) return true;
  if (row.querySelector('[data-hold]')) return true;
  const flags = [...row.querySelectorAll('.chip, [role="status"]')];
  // Compact tables with inline forms do not carry mobile data-field labels.
  const headers = row.closest('table')?.tHead?.rows[0]?.cells;
  for (const cell of row.cells ?? []) {
    const name = cell.dataset.field ?? headers?.[cell.cellIndex]?.textContent;
    if (/^(status|state)$/i.test(name?.trim())) flags.push(cell);
  }
  for (const flag of flags) {
    const status = flag.textContent.trim().toLowerCase().replace(/[_-]+/g,' ');
    if (/^(?:not required|closed|cancelled|rejected|resolved|scheduled|returned|written off|normal)$/.test(status)) continue;
    if (flag.matches('.chip-danger,.chip-warn') ||
        /^(?:pending|awaiting|overdue|requested|needs? |unresolved|not yet remitted|unpaid|failed|disputed|unassigned|submitted|approval required|action required|not ready)/.test(status)) return true;
  }
  return false;
}

export function counts(panel) {
  if (panel.matches('.thread-group')) {
    const n = panel.querySelectorAll(':scope > [data-thread]').length;
    return panel.dataset.group === 'waiting' ? {green: 0, red: n} : {green: n, red: 0};
  }
  const rows = [...panel.querySelectorAll('table > tbody > tr')].filter(r =>
    !r.closest('tr[hidden],tbody[hidden],table[hidden]') && !r.parentElement.closest('td'));
  // Device tabs mark each counter, printer and gate device; data-attention says whether it needs someone.
  const items = panel.querySelectorAll('[data-device-item]:not([data-enrollment-code])');
  if (items.length && !rows.length) {
    const red = [...items].filter(d => d.dataset.attention === 'true').length;
    return {green: items.length - red, red};
  }
  if (!rows.length && !panel.querySelector('table, p.empty')) {
    const devices = [...panel.querySelectorAll('[data-counter-status], [data-gate-device-status], [data-unassigned] [data-printer-status]')];
    if (!devices.length) return null;
    const red = devices.filter(d => d.closest('[data-unassigned]') || d.querySelector('[data-print-setup]') ||
      (d.dataset.counterStatus ?? d.dataset.gateDeviceStatus) !== 'active').length;
    return {green: devices.length - red, red};
  }
  let red = 0;
  for (const row of rows) if (needsAttention(row)) red++;
  return { green: rows.length - red, red };
}

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function heading(el) {
  if (el.matches('[hidden],.sr-only')) return null;
  if (el.matches('h2')) return el;
  if (el.matches('section')) return el.querySelector(':scope > .section-head > h2, :scope > h2');
  return null;
}

// Older boards use standalone headings. Keep the following controls and rows together.
function panelsFor(root, drawer = false) {
  if (root.matches('.role-home')) {
    return [...root.querySelectorAll(':scope > .thread-group')].map(panel => {
      const title = heading(panel);
      return {panel, title, label: title.firstChild.textContent.trim()};
    });
  }
  const pair = root.querySelector(':scope > .paired-sections');
  if (pair) pair.replaceWith(...pair.childNodes);
  const children = [...root.children];
  const markers = children.filter(el => (!drawer || el.matches('section.section')) && heading(el));
  if (markers.length < 2) return [];
  return markers.map((marker, i) => {
    const title = heading(marker);
    let panel = marker;
    if (title === marker) {
      panel = node('section','section tab-grouped');
      marker.before(panel);
      while (panel.nextSibling && panel.nextSibling !== markers[i+1]) panel.append(panel.nextSibling);
    }
    return { panel, title, label: title.textContent.trim() };
  });
}

function refreshCount(entry) {
  const totals = counts(entry.panel);
  const label = entry.label.replace(/\s*\(\d+\)$/, '');
  entry.button.replaceChildren(node('span','tab-name', totals ? label : entry.label));
  if (!totals) return;
  for (const [tone, meaning] of [['green','without an attention flag'], ['red','needing attention']]) {
    const value = totals[tone];
    const badge = node('span','tab-total tab-' + tone, value.toLocaleString('en-IN'));
    badge.title = value + ' ' + meaning;
    if (!value) badge.dataset.zero = '';
    badge.append(node('span','sr-only',' ' + meaning));
    entry.button.append(badge);
  }
}

let activeBoard;
let recordBoard;
// Decision lists use a hidden record key or a picker in a shared approval form.
export function approvalControl(body, id) {
  if (!body || !id) return;
  for (const form of body.querySelectorAll('form[action]')) {
    if (!/\/(approve|decide|authorise|review)$/.test(form.getAttribute('action'))) continue;
    const input = [...form.querySelectorAll('input[type=hidden],select option')].find(el => el.value === id);
    if (input) return input;
  }
}
function build(body, drawer = false) {
  if (!body) return;
  let entries = panelsFor(body, drawer);
  if (!drawer && entries.length < 2) {
    // Counters and printers (src/device-view.ts) sits one level down when a guide card leads the page (.guide-rest).
    for (const wrapper of body.querySelectorAll(':scope > div:not(.work-guide,.policy-grid,.cards,.steps,.acc-page), :scope > .guide-rest > [data-devices]')) {
      entries = panelsFor(wrapper);
      if (entries.length >= 2) break;
    }
  }
  if (entries.length < 2) return;
  const bar = node('div','board-tabs');
  const list = node('div','board-tablist');
  list.setAttribute('role','tablist');
  list.setAttribute('aria-label','Page sections');
  bar.append(list);
  entries[0].panel.before(bar);
  for (const [index, entry] of entries.entries()) {
    const { panel, title, label } = entry;
    const slug = label.toLowerCase().replace(/\s*\(\d+\)$/, '').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'section';
    let key = panel.id || title.id || slug;
    if (drawer) key = 'record-' + key;
    if (!panel.id && !title.id && document.getElementById(key)) key = 'section-' + (index+1) + '-' + slug;
    entry.key = key;
    if (drawer) panel.id = key;
    if (!panel.id) panel.id = title.id ? 'panel-' + key : key;
    const button = entry.button = node('button','board-tab');
    button.type = 'button';
    button.id = (drawer ? 'record-tab-' : 'section-tab-') + index;
    button.setAttribute('role','tab');
    button.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role','tabpanel');
    panel.setAttribute('aria-labelledby',button.id);
    panel.tabIndex = 0;
    list.append(button);
    refreshCount(entry);
    button.onclick = () => select(entry, true);
    button.onkeydown = event => {
      const n = entries.length;
      const next = { ArrowLeft:(index+n-1)%n, ArrowRight:(index+1)%n, Home:0, End:n-1 }[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      event.stopPropagation();
      select(entries[next], true);
      entries[next].button.focus({preventScroll:true});
    };
  }
  if (list.querySelector('.tab-total')) {
    const legend = node('div','tab-legend');
    legend.append(node('span','tab-green','No attention flag'),node('span','tab-red','Needs attention'));
    bar.append(legend);
  }

  let selected;
  function select(target, push = false) {
    if (!drawer && (push || location.hash)) document.querySelector('.section-desk')?.removeAttribute('data-choosing');
    if (selected === target) return;
    selected = target;
    for (const entry of entries) {
      const active = entry === target;
      entry.button.setAttribute('aria-selected', String(active));
      entry.button.tabIndex = active ? 0 : -1;
      entry.panel.hidden = !active;
    }
    if (push) {
      const url = new URL(location.href);
      url.hash = target.key;
      if (drawer) history.replaceState(history.state, '', url);
      else history.pushState(history.state, '', url);
    }
    const left = target.button.offsetLeft;
    if (left < list.scrollLeft || left + target.button.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollLeft = Math.max(0, left - 10);
    if (push && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({block:'start'});
  }
  function reveal(hash, initial = false) {
    if (!hash) { select(entries[0]); return; }
    let id;
    try { id = decodeURIComponent(hash.slice(1)); } catch { id = ''; }
    const anchor = id.startsWith('approval-')
      ? approvalControl(body, id.slice(9))
      : document.getElementById(id);
    const match = entries.find(e => e.key === id || e.panel.contains(anchor));
    if (match) select(match);
    else if (!selected) select(entries[0]);
    if (initial && match && (match.panel === anchor || match.title === anchor)) bar.scrollIntoView({block:'start'});
  }
  reveal(!drawer && history.state?.drawer ? '' : location.hash, !drawer && !activeBoard);
  const observer = new MutationObserver(changes => {
    for (const entry of entries) if (changes.some(change => entry.panel.contains(change.target))) refreshCount(entry);
  });
  for (const {panel} of entries) observer.observe(panel, {subtree:true, childList:true, attributes:true, attributeFilter:['hidden','data-tab-attention']});
  return { reveal, disconnect: () => observer.disconnect(), entries, bar, selected: () => selected };
}
import { workLayout } from './journeys.js';

function mountTaskView() {
  const bar = document.querySelector('main#main [data-task-layout]');
  if (!bar || !bar.hidden) return;
  const toggle = bar.querySelector('[data-toggle-task]');
  const menu = bar.querySelector('[data-task-menu]');
  const scope = document.querySelector('meta[name="work-scope"]')?.content;
  workLayout(bar, bar, toggle, scope, () => sessionStorage);
  menu.addEventListener('click', () => {
    menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') !== 'true'));
  });
  toggle.addEventListener('click', () => menu.setAttribute('aria-expanded','false'));
  const main = bar.closest('main');
  main.querySelector('#task-menu')?.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    menu.setAttribute('aria-expanded','false');
    menu.focus();
  });
  // Keep filtered results and deep links immediately visible in either layout.
  const modules = main.querySelector('.overview > .section:has(form[role="search"])');
  if (modules && !new URL(location.href).searchParams.get('q') && !location.hash) {
    const reveal = document.createElement('button');
    reveal.type = 'button';
    reveal.className = 'module-disclosure';
    modules.id ||= 'workspace-modules';
    reveal.setAttribute('aria-controls',modules.id);
    const expand = open => {
      reveal.setAttribute('aria-expanded',String(open));
      reveal.textContent = open ? 'Hide modules' : 'Browse all modules →';
    };
    expand(false);
    reveal.addEventListener('click',()=>expand(reveal.getAttribute('aria-expanded')!=='true'));
    modules.before(reveal);
  }
}

// Offer work from the mounted page only. Keep the real controls, validation,
// deep links and unsaved fields in place while moving between tasks.
// Show one physical counter at a time without moving or cloning any forms.
function counterPicker(body) {
  const stations = [...body.querySelectorAll('.device-counters > [data-counter]')];
  if (stations.length < 2) return;
  const label = node('label','station-picker','Choose a counter');
  const select = node('select');
  for (const station of stations) {
    const name = station.querySelector('h2,h3')?.firstChild?.textContent?.trim() || station.dataset.counter;
    const state = station.dataset.counterStatus !== 'active' ? ' · Disabled' :
      station.querySelector('[data-print-setup]') ? ' · Check printer' : '';
    select.add(new Option(name+state,station.id));
  }
  function show(id) {
    const chosen = stations.find(s=>s.id===id) || stations.find(s=>s.querySelector('[data-print-setup]')) || stations[0];
    select.value = chosen.id;
    for (const s of stations) s.toggleAttribute('data-other-station',s!==chosen);
  }
  show(location.hash.slice(1));
  select.onchange = () => {
    show(select.value);
    history.replaceState(history.state,'','#'+select.value);
  };
  label.append(select);
  stations[0].parentElement.before(label);
}

function moduleDesk(board) {
  const main = document.querySelector('main#main');
  const body = main?.querySelector(':scope > .page-body');
  const header = main?.querySelector(':scope > .page-head');
  if (!body || !header || !main.querySelector('[data-ticket-supervisor]')) return;
  const home = node('a','supervisor-home','← My work');
  home.href = '/temple';
  header.before(home);
  const path = location.pathname;
  if (path === '/temple/counter/tills') {
    const table = body.querySelector('table[data-tills]');
    if (table) for (const row of table.tBodies[0].rows) {
      for (const cell of row.cells) cell.dataset.tillLabel = table.tHead.rows[0].cells[cell.cellIndex].textContent.trim();
    }
  }
  // A page with an e-ticketing guide card (src/eticket-pages.ts) already leads with the one thing to do; no launcher desk over it.
  if (body.querySelector('.guide-card')) return;
  if (path === '/temple/devices') counterPicker(body);
  if (body.querySelector('.offering-progress') && body.querySelector('.tariff-grid')) {
    const details = node('button','offering-details');
    details.type = 'button';
    const expand = show => {
      body.toggleAttribute('data-offering-expanded',show);
      details.setAttribute('aria-expanded',String(show));
      details.textContent = show ? 'Hide additional details' : 'Show progress, slots, photo settings and history';
    };
    expand(!!location.hash || !!body.querySelector('[data-image-pending], [role="alert"]:not(:empty)'));
    details.onclick = () => expand(!body.hasAttribute('data-offering-expanded'));
    body.querySelector('.tariff-grid').after(details);
  }
  if (path === '/temple/counter/tills') {
    const table = body.querySelector('table[data-tills]');
    const issue = body.querySelector('[data-form=till-issue]');
    if (issue && !table) {
      const help = node('p','supervisor-instruction','Give the cashier the amount you enter. They must count and accept it before taking cash payments.');
      issue.before(help);
    }
  }
  if (!['/temple/catalogue','/temple/devices','/temple/refunds','/temple/gate/exceptions','/temple/reprints'].includes(path) ||
      main.querySelector('[data-sales-desk], [data-hold], [role=alert]:not(:empty)') ||
      location.search || location.pathname.split('/').length > 4) return;
  const actions = [...main.querySelectorAll(':scope > .page-actions a[href]:not([hidden],[aria-disabled=true])')]
    .filter(a => !a.closest('[hidden],details') && a.textContent.trim());
  const sections = board?.entries ?? [];
  if (!sections.length && !body.querySelector('[data-setup-progress],[data-devices]') && (!actions.length || body.querySelector('form:not([method=get])'))) return;
  const desk = node('section','cw-desk section-desk');
  const image = header.querySelector('img') ?? document.querySelector('#assignment-card img');
  if (image) desk.append(image.cloneNode());
  const title = header.querySelector('h1')?.textContent;
  const hint = body.querySelector('.task-intro')?.textContent || header.querySelector('.subtitle')?.textContent;
  const back = node('button','change-work','← Choose another task');
  back.type = 'button';
  const choices = [];
  const open = entry => {
    desk.removeAttribute('data-choosing');
    if (entry) {
      entry.button.click();
      entry.panel.focus();
    } else back.focus();
  };
  for (const entry of sections) {
    const red = counts(entry.panel)?.red;
    choices.push({label:entry.label, red, run:()=>open(entry)});
  }
  const attention = choices.find(choice => choice.red);
  const links = actions.map(a=>({label:a.innerText.trim().replace(/\s+C$/, ''),run:()=>a.click()}));
  const devices = body.querySelector('[data-devices]');
  if (devices) {
    const register = sections.find(e=>e.panel.matches('[data-device-register]'));
    for (const [type,label] of [['counter','Register counter'],['printer','Register printer']]) {
      const form = devices.querySelector('[data-form="'+type+'-register"]');
      if (form) links.push({label,run:()=>{
        devices.dataset.register = type;
        open(register);
        form.querySelector('input')?.focus();
      }});
    }
  }
  const catalogue = body.querySelector('[data-setup-progress]');
  if (catalogue) {
    const assign = body.querySelector('a[href="/temple/counter/tickets"]');
    if (assign) links.push({label:'Assign tickets', run:()=>assign.click()});
    links.unshift({label:'Prices and slots',run:()=>open()});
  }
  if (!sections.length && !catalogue) choices.push({label:'View '+title,run:()=>open()});
  const lead = attention || links[0] || choices[0];
  if (!lead) return;
  desk.append(node('div','cw-state',title),node('h1','',lead.label));
  if (catalogue) desk.append(node('p','','Choose a darshan or seva to check its price and open booking slots. New prices need independent approval.'));
  else if (devices) desk.append(node('p','','Check the counter, assigned tickets and printer before the cashier starts work.'));
  else if (attention) desk.append(node('p','',attention.red+(attention.red===1?' record needs':' records need')+' attention. Review the flagged records first.'));
  else if (hint) desk.append(node('p','',hint));
  function button(choice, primary) {
    const b = node('button',primary?'cw-action':'other-choice', (primary && !links.includes(choice) ? 'Open ' : '')+choice.label+(primary?' →':''));
    b.type = 'button';
    b.onclick = choice.run;
    return b;
  }
  desk.append(button(lead,true));
  const nav = node('nav');
  nav.setAttribute('aria-label','Other tasks');
  const remaining = [...links,...choices].filter(choice=>choice!==lead);
  for (const choice of remaining.slice(0,3)) nav.append(button(choice,false));
  if (remaining.length) desk.append(nav);
  if (remaining.length>3) {
    const more = node('details');
    more.append(node('summary','','More tasks'));
    for (const choice of remaining.slice(3)) more.append(button(choice,false));
    desk.append(more);
  }
  const choose = () => {
    if (devices) delete devices.dataset.register;
    if (location.hash) history.replaceState(history.state,'',location.pathname+location.search);
    desk.setAttribute('data-choosing','');
    desk.querySelector('button').focus();
  };
  back.onclick = choose;
  if (!location.hash && (catalogue || devices)) desk.setAttribute('data-choosing','');
  else if (!location.hash && attention) sections.find(e=>e.label===attention.label)?.button.click();
  header.before(desk,back);
}

function mount() {
  mountTaskView();
  activeBoard?.disconnect();
  activeBoard = build(document.querySelector('main#main .page-body, main#main .role-home'));
  moduleDesk(activeBoard);
}
function mountRecord() {
  recordBoard?.disconnect();
  const body = document.querySelector('dialog.drawer[open] .drawer-body');
  recordBoard = build(body, true);
  if (recordBoard) {
    const observer = recordBoard;
    body.closest('dialog').addEventListener('close', () => {
      observer.disconnect();
      if (recordBoard === observer) recordBoard = null;
    }, {once:true});
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('myp:main-updated',mount);
  document.addEventListener('myp:record-open',mountRecord);
  window.addEventListener('hashchange', () => {
    if (!history.state?.drawer) activeBoard?.reveal(location.hash);
  });
  window.addEventListener('popstate', () => {
    if (!history.state?.drawer) activeBoard?.reveal(location.hash);
  });
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    const board = link?.closest('dialog.drawer') ? recordBoard : activeBoard;
    if (!link || !board || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const entry = board.entries.find(e => '#' + e.key === link.hash || (board === recordBoard && '#'+e.key === '#record-' + link.hash.slice(1)));
    if (!entry) return;
    event.preventDefault();
    entry.button.click();
    entry.button.focus({preventScroll:true});
    board.bar.scrollIntoView({block:'start'});
  });
  document.addEventListener('submit', event => {
    const form = event.target;
    if (activeBoard && form.method === 'get' && form.closest('.page-body') && !form.closest('dialog')) {
      const url = new URL(form.action);
      if (url.pathname === location.pathname && !url.hash) {
        url.hash = activeBoard.selected().key;
        form.action = url.href;
      }
    }
  }, true);
  mount();
  mountRecord();
}
