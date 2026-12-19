// The work view (src/fund-ux.ts): choice buttons, number pads, live totals and the waiting work in the side panel.
// Presentation only. Every form keeps its own fields; these controls write into them, and the server still checks everything.
const laptop = matchMedia('(min-width:960px)');
// Every e-ticket page: set up, counters, selling, gate, refunds and the public booking desk.
const ETICKET = /^\/temple\/(catalogue|slots|counter|counters|devices|reprints|gate|refunds|policies|settings|finance)(\/|$)/;
const el = (tag, text, className) => { const n = document.createElement(tag); if (text) n.textContent = text; if (className) n.className = className; return n; };
const paise = v => /^\d{1,10}(\.\d{1,2})?$/.test(String(v).trim()) ? Math.round(Number(v) * 100) : null;
const rupees = p => '₹' + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 });
const changed = input => { input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); };

// A short list becomes buttons. The select stays in the form (out of sight) and holds the value.
function pills(select, allowEmpty = false) {
  const options = [...select.options];
  if (select.dataset.pills || select.multiple || options.length > 7 || options.length < 2 || (!allowEmpty && options.some(o => !o.value))) return;
  const label = select.closest('label');
  if (!label) return;
  select.dataset.pills = '1';
  const name = [...label.childNodes].filter(n => n !== select && !n.contains?.(select)).map(n => n.textContent).join(' ').trim() || select.getAttribute('aria-label') || '';
  const group = el('div', '', 'work-pills');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', name);
  group.append(el('span', name, 'work-pills-name'));
  const row = el('div', '', 'work-pills-row');
  const buttons = options.map(o => {
    const b = el('button', o.textContent.replace(/ \(for a set purpose\)$/, ''));
    b.type = 'button';
    b.addEventListener('click', () => { if (select.value === o.value) return; select.value = o.value; changed(select); });
    row.append(b);
    return [b, o];
  });
  group.append(row);
  const sync = () => buttons.forEach(([b, o]) => { b.setAttribute('aria-pressed', String(select.value === o.value)); b.disabled = select.disabled || o.disabled; });
  select.addEventListener('change', sync);
  select.form?.addEventListener('reset', () => setTimeout(sync));
  label.classList.add('work-native');
  label.before(group);
  sync();
}

// A number pad for touch screens at the counter. The keyboard works as before.
function pad(target, name) {
  const keys = el('div', '', 'work-keys');
  keys.setAttribute('role', 'group');
  keys.setAttribute('aria-label', name);
  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'Delete']) {
    const b = el('button', k);
    b.type = 'button';
    b.addEventListener('pointerdown', event => event.preventDefault());
    b.addEventListener('click', () => {
      const input = target();
      if (!input || input.disabled || input.readOnly) return;
      const next = k === 'Delete' ? input.value.slice(0, -1) : (input.value === '0' ? '' : input.value) + k;
      // Never more than the field itself allows.
      if (k !== 'Delete' && input.pattern && !new RegExp('^(?:' + input.pattern + ')$').test(next)) return;
      input.value = next;
      changed(input);
    });
    keys.append(b);
  }
  return keys;
}

function donation(form) {
  const amount = form.elements.namedItem('amount'), submit = form.querySelector('button[type=submit]');
  if (!amount || !submit) return;
  const plain = submit.textContent;
  const show = () => { const p = paise(amount.value); submit.textContent = p ? 'Give receipt for ' + rupees(p) : plain; };
  form.addEventListener('input', show);
  form.addEventListener('reset', () => setTimeout(show));
  show();
}

const compare = (out, got, want, same, than) => {
  if (!out) return;
  out.textContent = got === null || !want ? '' : got === want ? same : `${rupees(Math.abs(got - want))} ${got < want ? 'less' : 'more'} than ${than}`;
  out.dataset.match = got === want ? 'yes' : 'no';
};
function deposit(form) {
  const boxes = [...form.querySelectorAll('[data-remit-receipt]')], total = form.querySelector('[data-ticked-total]');
  const amount = form.elements.namedItem('amount'), match = form.querySelector('[data-ticked-match]');
  const show = () => {
    const on = boxes.filter(b => b.checked), sum = on.reduce((n, b) => n + Number(b.dataset.paise), 0);
    if (total) {
      total.hidden = !on.length;
      total.querySelector('span').textContent = `${on.length} receipt${on.length === 1 ? '' : 's'} ticked`;
      total.querySelector('strong').textContent = rupees(sum);
    }
    compare(match, paise(amount.value), sum, 'Matches the ticked receipts', 'the ticked receipts');
  };
  form.addEventListener('input', show);
  form.addEventListener('change', show);
  show();
}
function boxDeposit(form) {
  const amount = form.querySelector('[data-expected-paise]'), out = form.querySelector('[data-amount-match]');
  amount?.addEventListener('input', () => compare(out, paise(amount.value), Number(amount.dataset.expectedPaise), 'Matches the count', 'the count'));
}
function witness(form) {
  const seen = form.elements.namedItem('observedTotal'), why = form.querySelector('[data-dispute-reason]'), submit = form.querySelector('button[type=submit]');
  const counted = Number(form.closest('.work')?.querySelector('[data-count-total]')?.dataset.countTotal);
  const out = el('p', '', 'work-match');
  out.setAttribute('role', 'status');
  seen.closest('label').after(out);
  const plain = submit.textContent;
  const show = () => {
    const dispute = form.elements.namedItem('decision').value === 'dispute';
    if (why) why.hidden = !dispute;
    submit.textContent = dispute ? 'Send: it does not match' : plain;
    compare(out, paise(seen.value), counted, 'Matches the count on this screen', 'the count on this screen');
  };
  form.addEventListener('input', show);
  form.addEventListener('change', show);
  show();
}
function count(form) {
  const inputs = [...form.querySelectorAll('input[data-keypad=pieces]')], place = form.querySelector('[data-count-pad]');
  if (!inputs.length || !place) return;
  let now = inputs.find(i => !i.value) ?? inputs[0];
  const title = el('p', '', 'work-pad-title'), next = el('button', 'Next', 'btn-secondary');
  next.type = 'button';
  const mark = input => {
    now = input;
    inputs.forEach(i => i.closest('tr')?.toggleAttribute('data-now', i === now));
    title.textContent = now.getAttribute('aria-label');
  };
  next.addEventListener('click', () => { const i = inputs[(inputs.indexOf(now) + 1) % inputs.length]; mark(i); i.focus(); });
  inputs.forEach(i => i.addEventListener('focus', () => mark(i)));
  place.append(title, pad(() => now, 'Number pad'), next);
  mark(now);
}
function adjustment(form) {
  const out = form.querySelector('[data-adjust-total]');
  if (!out) return;
  form.addEventListener('input', () => { out.textContent = rupees([...form.querySelectorAll('input[data-paise]')].reduce((n, i) => n + (Number(i.value) || 0) * Number(i.dataset.paise), 0)); });
}
const forms = { 'donation-issue': donation, 'remittance-record': deposit, 'hundi-remit': boxDeposit, 'hundi-witness': witness, 'hundi-count': count, 'hundi-adjustment': adjustment };

function enhance() {
  document.querySelectorAll('[data-work] form, form[data-form="remittance-record"]').forEach(form => {
    if (form.dataset.workReady) return;
    form.dataset.workReady = '1';
    // The donor details form keeps its list: its one button must stay the one that shows the details.
    if (!form.matches('[data-donor-reveal]')) form.querySelectorAll('select').forEach(pills);
    form.querySelectorAll('input[data-keypad]:not([data-keypad=pieces])').forEach(input => input.closest('label').after(pad(() => input, 'Number pad')));
    forms[form.dataset.form]?.(form);
  });
  // E-ticket sale (mockup F15): how the devotee pays is one tap. "Not recorded" stays a choice, as on the list.
  document.querySelectorAll('form[data-form="order-create"] select[name=tender]').forEach(select => pills(select, true));
}

// ---- Waiting work in the side panel ----
// On a laptop the page's own list moves into the panel; on a phone it stays on top of the page.
let elsewhere;
async function otherWork(queue) {
  const scope = document.querySelector('meta[name=work-scope]')?.content, space = location.pathname.split('/')[1];
  if (!scope || !['temple', 'ministry'].includes(space)) return;
  elsewhere ??= fetch('/' + space + '/workload', { headers: { 'X-Work-Scope': scope }, cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
  const data = await elsewhere;
  if (!data || !queue.isConnected || queue.querySelector('[data-elsewhere]')) return;
  // The list page behind an open record: its own waiting work is already shown.
  const here = location.pathname.replace(/\/(receipts|openings|boxes|remittances|new)(\/.*)?$/, '').replace(/(\/valuables)\/.*$/, '$1');
  // E-ticket pages (mockup F01..F31, 2026-12-19) list every e-ticket job, this page's too, as the panel holds nothing else.
  const tickets = queue.hasAttribute('data-eticket-queue');
  const module = tickets ? ETICKET : /^\/(temple\/(donations|hundi)|ministry\/(funds|modules\/finance))/;
  const rows = [...(tickets ? (data.approvals ?? []).map(a => ({ ...a, count: a.count ?? 1 })) : []), ...(data.items ?? data.rows ?? [])].filter(r => r.count > 0 && r.priority !== 'info' && module.test(r.href) && (tickets || here !== r.href.split('?')[0]));
  if (tickets) {
    const title = queue.querySelector('h2');
    if (title) title.textContent = rows.length ? (rows.length === 1 ? '1 thing needs you' : rows.length + ' things need you') : 'Nothing is waiting for you';
  }
  if (!rows.length) return;
  const box = el('div'); box.dataset.elsewhere = '';
  if (!tickets) box.append(el('h2', 'On other pages'));
  const list = el('ul');
  for (const r of rows.slice(0, 3)) {
    const a = el('a'); a.href = r.href;
    a.append(el('strong', r.label), el('span', String(r.count)));
    const li = el('li'); li.append(a); list.append(li);
  }
  box.append(list);
  // The menu below keeps its place when these rows arrive above it.
  const side = queue.closest('#sidebar'), row = side?.querySelector('.nav-list [aria-current=page]'), was = row?.getBoundingClientRect().top;
  queue.append(box);
  // Never scroll the panel to the top here: the chosen menu row stays where menu.js put it (fix b189dbf, lost once in 40d201d).
  if (side && row?.getClientRects().length) side.scrollTop += row.getBoundingClientRect().top - was;
}
function place() {
  const side = document.querySelector('#sidebar'), body = document.querySelector('main#main .page-body');
  const fresh = document.querySelector('main#main [data-work-queue]'), moved = side?.querySelector('[data-work-queue]');
  // The focused view has no side panel.
  const focused = !!document.querySelector('#main [data-focused]');
  if (laptop.matches && side && !focused) {
    if (fresh) {
      moved?.remove();
      side.querySelector('.mobile-menu-head')?.after(fresh);
      void otherWork(fresh);
    } else if (moved) void otherWork(moved);
    else if (ETICKET.test(location.pathname) || document.querySelector('#main [data-eticket-today]')) {
      // An e-ticket page with no list of its own: the panel shows the viewer's e-ticket jobs from the workload.
      const queue = el('div', '', 'work-queue');
      queue.setAttribute('role', 'region'); queue.setAttribute('aria-label', 'Your e-ticket jobs');
      queue.dataset.workQueue = ''; queue.setAttribute('data-eticket-queue', '');
      queue.append(el('h2', 'Your e-ticket jobs'));
      // Added after menu.js put the menu back, so the chosen row is held at its height while the list goes in above it.
      const row = side.querySelector('.nav-list [aria-current=page]'), was = row?.getBoundingClientRect().top;
      side.querySelector('.mobile-menu-head')?.after(queue);
      if (row?.getClientRects().length) side.scrollTop += row.getBoundingClientRect().top - was;
      void otherWork(queue);
    }
  } else if (moved && body) body.prepend(moved);
  current();
}
function current(url) {
  const open = url ?? (document.querySelector('dialog.drawer[open]') ? location.href : '');
  const path = open && new URL(open, location.href).pathname;
  document.querySelectorAll('[data-work-queue] a').forEach(a => { if (path && a.pathname === path && !a.hash) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
}

// The side panel stays in sight beside an open work view. A click on it closes the view first (unsaved edits are still asked about),
// then goes where the click pointed.
document.addEventListener('click', event => {
  const dialog = event.target;
  if (!event.isTrusted || !dialog.matches?.('dialog.drawer:has([data-work])') || !laptop.matches) return;
  const { clientX: x, clientY: y } = event;
  if (x >= dialog.getBoundingClientRect().left) return;
  const before = location.href;
  setTimeout(async () => {
    if (document.querySelector('dialog.drawer[open]')) return;
    if (location.href === before) await new Promise(done => { addEventListener('popstate', done, { once: true }); setTimeout(done, 300); });
    setTimeout(() => document.elementFromPoint(x, y)?.closest('#sidebar :is(a,button,summary), .topbar :is(a,button)')?.click(), 60);
  });
}, true);

document.addEventListener('myp:record-open', event => { enhance(); current(event.detail); });
document.addEventListener('myp:record-closed', () => current(''));
document.addEventListener('myp:main-updated', () => { elsewhere = undefined; place(); enhance(); });
laptop.addEventListener('change', place);
const main = document.querySelector('main#main');
if (main) new MutationObserver(place).observe(main, { subtree: true, attributes: true, attributeFilter: ['data-focused'] });
place();
enhance();
