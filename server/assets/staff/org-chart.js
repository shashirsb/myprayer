// Org chart (Shashi 2026-12-18): a full-screen window opened from the top bar. It reads GET /v1/org-chart (src/org-chart.ts) and draws the
// line from the District Commissioner down: the EO, one branch per administrator with only the modules they run, and for the chosen module
// what its administrator creates, who does the work and what goes to the EO. "Who can do what" shows the same as one table.
const icons = {
  ticket: 'M3 9a3 3 0 0 0 0 6v3h18v-3a3 3 0 0 0 0-6V6H3zM13 6v12',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9h6M9 12h6M12 12l-3 4',
  bed: 'M3 18V7M3 13h18v5M21 13a3 3 0 0 0-3-3h-7v3M7 11h.01',
  bowl: 'M3 11h18a9 9 0 0 1-18 0zM8 7c0-1 1-1 1-2M12 7c0-1 1-1 1-2M16 7c0-1 1-1 1-2',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  car: 'M5 16h14v-4l-2-5H7l-2 5zM7 19v-3M17 19v-3M8 12h8',
  chat: 'M4 5h16v11H9l-5 4z',
  cart: 'M3 4h2l2 11h11l2-8H6M9 20h.01M17 20h.01',
  wrench: 'M14 6a4 4 0 0 0 5 5l-9 9-3-3 9-9a4 4 0 0 1-2-2z',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  home: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',
  gem: 'M6 4h12l3 5-9 11L3 9zM3 9h18M9 4l3 16M15 4l-3 16',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 3a4 4 0 0 1 0 8M22 21c0-3-2-5-4-6',
  book: 'M4 4h7a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H4zM20 4h-6M20 4v13h-6',
  org: 'M9 2h6v5H9zM2 17h6v5H2zM16 17h6v5h-6zM12 7v5M5 17v-3h14v3',
};
const tones = ['#1f5c4a', '#8a4a0f', '#3d4f9a', '#7a2e5c', '#2f6f7a', '#5c5a1f'];

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false || v === null) continue;
    if (k === 'class') node.className = v; else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v); else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}
function svg(name, size = 20) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', icons[name] ?? icons.org);
  s.append(p);
  return s;
}
const initials = name => { const w = String(name).split(/\s+/).filter(x => /^[A-Za-z]/.test(x)); return ((w[0]?.[0] ?? '') + (w.length > 1 ? w.at(-1)[0] : '')).toUpperCase() || '•'; };
const toneOf = name => tones[[...String(name)].reduce((a, c) => a + c.charCodeAt(0), 0) % tones.length];
const avatar = (name, cls = 'oc-avatar') => el('span', { class: cls, 'aria-hidden': 'true', style: '--tone:' + toneOf(name) }, initials(name));
const names = people => people.map(p => p.name).join(', ');

function personNode(title, people, o = {}) {
  const lead = people[0];
  return el('div', { class: 'oc-node' + (o.dark ? ' oc-dark' : '') + (o.you ? ' is-you' : '') + (o.dashed ? ' oc-dashed' : '') },
    lead ? avatar(lead.name) : el('span', { class: 'oc-avatar oc-empty', 'aria-hidden': 'true' }, '?'),
    el('span', { class: 'oc-node-text' }, el('strong', { text: title }),
      el('small', { text: people.length ? names(people) + (people.some(p => p.you) ? ' (you)' : '') : 'Nobody holds this yet' })));
}

export function mountOrgChart(dialog) {
  if (!dialog) return;
  let data = null, view = 'chart', selected = null, query = '', temple = '';

  async function load() {
    dialog.replaceChildren(el('p', { class: 'oc-loading', role: 'status' }, 'Loading the org chart…'));
    try {
      const res = await fetch('/v1/org-chart' + (temple ? '?temple=' + encodeURIComponent(temple) : ''), { cache: 'no-store' });
      if (!res.ok) throw new Error();
      data = await res.json();
      const chart = data.chart;
      if (chart) selected = selected && chart.modules.some(m => m.key === selected) ? selected : chart.you.modules[0] ?? chart.modules[0]?.key;
      render();
    } catch {
      dialog.replaceChildren(header(), el('p', { class: 'oc-loading', role: 'status' }, 'The org chart could not be loaded. Close it and try again.'));
    }
  }

  function header() {
    const chart = data?.chart;
    const seg = (id, label) => el('button', { type: 'button', 'aria-pressed': String(view === id), onclick: () => { view = id; render(); } }, label);
    const picker = data?.temples?.length > 1 ? el('label', { class: 'oc-temple' }, el('span', { class: 'sr-only' }, 'Temple'),
      el('select', { onchange: e => { temple = e.target.value; load(); } }, data.temples.map(t => el('option', { value: t.id, selected: t.id === chart?.temple.id }, t.name)))) :
      el('span', { class: 'oc-temple' }, chart?.temple.name ?? '');
    const search = el('input', { type: 'search', placeholder: 'Find a person or module', 'aria-label': 'Find a person or module', value: query,
      oninput: e => { query = e.target.value; render(true); } });
    return el('header', { class: 'oc-head' }, el('img', { class: 'oc-logo', src: '/staff/art/mytemple-logo', alt: '', width: 60, height: 60 }), el('h2', { id: 'org-chart-title' }, 'Org chart'), picker,
      el('span', { class: 'oc-spacer' }), search,
      el('div', { class: 'oc-seg', role: 'group', 'aria-label': 'View' }, seg('chart', 'Chart'), seg('table', 'Who can do what')),
      el('button', { type: 'button', class: 'oc-close', 'aria-label': 'Close org chart', onclick: () => dialog.close() }, 'Close'));
  }

  const matches = m => !query.trim() || [m.label, m.adminLabel, ...m.admins.map(p => p.name), ...m.workers.map(p => p.name + ' ' + p.role), ...m.creates, ...m.does, ...m.eo]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase());

  function tile(m, you) {
    // The people by first name, as on the approved design: "Anil, Bhagya +2".
    const shown = [...new Set(m.workers.map(p => p.name.split(/\s+/)[0]))];
    return el('button', { type: 'button', class: 'oc-tile' + (you ? ' is-you' : '') + (m.key === selected ? ' is-selected' : '') + (matches(m) ? '' : ' is-dim'),
      'aria-pressed': String(m.key === selected), 'data-module': m.key, onclick: () => { selected = m.key; render(); } },
      el('span', { class: 'oc-tile-icon' }, svg(m.icon, 18)), el('span', { class: 'oc-tile-name' }, m.label),
      el('small', { class: 'oc-tile-people' }, shown.length ? shown.slice(0, 2).join(', ') + (shown.length > 2 ? ' +' + (shown.length - 2) : '') : 'No workers yet'));
  }

  function chartView(chart) {
    const youSet = new Set(chart.you.modules);
    const byKey = new Map(chart.modules.map(m => [m.key, m]));
    const branches = chart.administrators.map(a => ({ title: a.name + (a.you ? ' (you)' : ''), sub: 'Administrator · ' + a.modules.length + (a.modules.length === 1 ? ' module' : ' modules'), name: a.name, modules: a.modules }));
    const orphan = chart.modules.filter(m => !m.admins.length).map(m => m.key);
    if (orphan.length) branches.push({ title: 'No administrator yet', sub: 'The EO decides for these', name: '', modules: orphan, empty: true });
    const tree = el('div', { class: 'oc-tree' },
      el('p', { class: 'oc-band' }, 'Ministry'),
      personNode(chart.ministry.title, chart.ministry.people, { you: true }),
      el('span', { class: 'oc-v is-you', 'aria-hidden': 'true' }),
      el('p', { class: 'oc-band' }, 'Temple'),
      // The EO sits in the middle column so the line runs straight down from the EO; the people beside the EO sit in the right column.
      el('div', { class: 'oc-row' }, el('span', { class: 'oc-row-gap', 'aria-hidden': 'true' }),
        personNode('Executive Officer', chart.eo, { dark: true, you: true }),
        el('div', { class: 'oc-side' }, chart.side.map(s => personNode(s.title, s.people, { dashed: true })))),
      el('span', { class: 'oc-v is-you', 'aria-hidden': 'true' }),
      el('div', { class: 'oc-branches' + (branches.length === 1 ? ' is-single' : '') }, branches.map(b => {
        const mine = b.modules.some(k => youSet.has(k));
        // Each branch grows with its number of modules, so three or four administrators still share one row.
        const n = b.modules.length;
        return el('section', { class: 'oc-branch' + (mine ? ' is-you' : ''), 'aria-label': b.title, 'data-grow': n },
          el('div', { class: 'oc-node oc-admin' + (mine ? ' is-you' : '') + (b.empty ? ' oc-dashed' : '') },
            b.empty ? el('span', { class: 'oc-avatar oc-empty', 'aria-hidden': 'true' }, '–') : avatar(b.name),
            el('span', { class: 'oc-node-text' }, el('strong', { text: b.title }), el('small', { text: b.sub }))),
          el('span', { class: 'oc-v' + (mine ? ' is-you' : ''), 'aria-hidden': 'true' }),
          el('div', { class: 'oc-tiles' }, b.modules.map(k => tile(byKey.get(k), youSet.has(k)))));
      })),
      el('p', { class: 'oc-legend' }, el('span', { class: 'oc-key', 'aria-hidden': 'true' }), 'Your line, from your job up to the Ministry. Click a module to see who can do what.'));
    return el('div', { class: 'oc-body' }, el('div', { class: 'oc-canvas' }, tree), panel(chart, byKey.get(selected), youSet));
  }

  function panel(chart, m, youSet) {
    if (!m) return el('aside', { class: 'oc-panel' });
    const chip = text => el('span', { class: 'oc-chip' }, text);
    const person = p => el('span', { class: 'oc-person' }, avatar(p.name, 'oc-face'), p.name + (p.role ? ' · ' + p.role : '') + (p.you ? ' (you)' : ''));
    const step = (cls, title, sub) => el('li', { class: cls }, el('strong', {}, title), el('small', {}, sub));
    return el('aside', { class: 'oc-panel', 'aria-label': m.label + ' details' },
      el('div', { class: 'oc-panel-head' }, el('span', { class: 'oc-tile-icon oc-big' }, svg(m.icon, 24)),
        el('span', {}, el('h3', {}, m.label), el('small', {}, m.workers.length + (m.workers.length === 1 ? ' person does the work' : ' people do the work'))),
        youSet.has(m.key) ? el('em', { class: 'oc-badge' }, 'Your module') : null),
      el('section', {}, el('h4', {}, 'Creates and sets up'),
        el('p', { class: 'oc-who' }, m.admins.length ? m.admins.map(p => person({ name: p.name, you: p.you, role: m.adminLabel })) : el('span', { class: 'oc-muted' }, 'No ' + m.adminLabel.toLowerCase() + ' yet: the EO decides')),
        el('p', { class: 'oc-chips' }, m.creates.map(chip))),
      el('section', {}, el('h4', {}, 'Does the work'),
        el('p', { class: 'oc-who' }, m.workers.length ? m.workers.map(person) : el('span', { class: 'oc-muted' }, 'No workers yet')),
        el('ul', {}, m.does.map(d => el('li', {}, d)))),
      el('section', {}, el('h4', {}, 'How a request moves up'),
        el('ol', { class: 'oc-steps' },
          step('s1', 'Administrator prepares', m.admins.length ? names(m.admins) : 'The EO, until an administrator is named'),
          step('s2', 'EO approves', m.eo.join(', ') + (chart.eo.length ? ' · ' + names(chart.eo) : '')),
          step('s3', 'District Commissioner', 'Only to open or close this module' + (chart.ministry.people.length ? ' · ' + names(chart.ministry.people) : '')))));
  }

  function tableView(chart) {
    const rows = chart.modules.filter(matches).map(m => el('tr', {},
      el('th', { scope: 'row' }, el('span', { class: 'oc-cell-module' }, svg(m.icon, 18), m.label)),
      el('td', {}, m.admins.length ? names(m.admins) : el('span', { class: 'oc-muted' }, 'Nobody yet')),
      el('td', {}, m.creates.join(' · ')),
      el('td', {}, m.workers.length ? m.workers.map(p => p.name + ' (' + p.role + ')').join(', ') : el('span', { class: 'oc-muted' }, 'No workers yet')),
      el('td', { class: 'oc-eo' }, m.eo.join(' · '))));
    return el('div', { class: 'oc-body oc-table-wrap' }, el('div', { class: 'oc-scroll' }, el('table', { class: 'oc-table' },
      el('thead', {}, el('tr', {}, ['Module', 'Administrator', 'Creates and sets up', 'Does the work', 'EO approves'].map(h => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, rows.length ? rows : el('tr', {}, el('td', { colspan: '5', class: 'oc-muted' }, 'Nothing matches "' + query + '".'))))),
      el('p', { class: 'oc-muted oc-note' }, 'Opening or closing any module: the administrator asks, the EO approves, then the District Commissioner' +
        (chart.ministry.people.length ? ' (' + names(chart.ministry.people) + ')' : '') + ' approves.'));
  }

  function render(keepFocus = false) {
    const chart = data?.chart;
    const caret = keepFocus ? dialog.querySelector('.oc-head input')?.selectionStart : null;
    const scroll = dialog.querySelector('.oc-canvas')?.scrollTop;
    const body = !chart ? el('p', { class: 'oc-loading' }, 'There is no temple to show for this assignment.') : view === 'table' ? tableView(chart) : chartView(chart);
    dialog.replaceChildren(header(), body);
    if (scroll) dialog.querySelector('.oc-canvas')?.scrollTo(0, scroll);
    layoutBranches();
    if (keepFocus) { const input = dialog.querySelector('.oc-head input'); input?.focus(); if (caret != null) input?.setSelectionRange(caret, caret); }
  }

  // The line over the administrators runs from the first to the last branch of the first row; only that row hangs from it (rows wrap).
  function layoutBranches() {
    const row = dialog.querySelector('.oc-branches');
    if (!row) return;
    const branches = [...row.children];
    // Set through the CSSOM: the page's content policy refuses style attributes.
    if (!row.classList.contains('is-single')) for (const b of branches) { const n = +b.dataset.grow || 1; b.style.flex = `${n} 1 ${Math.max(230, Math.min(n, 4) * 112 + 40)}px`; }
    const top = branches[0]?.offsetTop;
    const first = branches.filter(b => b.offsetTop === top);
    for (const b of branches) b.classList.toggle('first-row', first.includes(b));
    const box = row.getBoundingClientRect();
    const centre = b => { const r = b.getBoundingClientRect(); return r.left + r.width / 2 - box.left; };
    row.style.setProperty('--bus-l', (first.length > 1 ? centre(first[0]) : box.width / 2) + 'px');
    row.style.setProperty('--bus-r', (first.length > 1 ? box.width - centre(first.at(-1)) : box.width / 2) + 'px');
  }
  addEventListener('resize', () => { if (dialog.open) layoutBranches(); });
  dialog.setAttribute('aria-labelledby', 'org-chart-title');
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  document.addEventListener('click', e => {
    const opener = e.target.closest?.('[data-org-chart-open]');
    if (!opener) return;
    e.preventDefault();
    document.getElementById('assignment-card')?.hidePopover?.();
    if (!dialog.open) dialog.showModal();
    load();
  });
}
mountOrgChart(document.getElementById('org-chart'));
