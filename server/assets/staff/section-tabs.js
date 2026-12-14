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
    for (const wrapper of body.querySelectorAll(':scope > div:not(.work-guide,.policy-grid,.cards,.steps)')) {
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
function mount() {
  activeBoard?.disconnect();
  activeBoard = build(document.querySelector('main#main .page-body, main#main .role-home'));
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
