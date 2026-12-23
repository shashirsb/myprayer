import './step-up.js';
import './receipt-image.js';
import { syncCash, workLayout } from './journeys.js';

function art(i){
const [bg,ink] = [['#fff3c4','#333'],['#eee','#1a1a1a'],['#fbe3e6','#a50d25'],
    ['#fdf0f2','#c8102e'],['#f5f5f5','#555'],['#ffe27a','#4a3a00']][i]
let tower='<path d="M-38 85H38V93H-38ZM-31 85V68H31V85M-8 85V76Q0 65 8 76V85M-25 73V83M25 73V83"/>'
for(let n=0;n<4;n++){let w=34-n*5;tower+='<g transform="translate(0 '+(68-n*11)+')"><path d="M-'+w+' 0H'+w+'l3 -4H-'+(w+3)+'ZM-'+(w-4)+' -4V-11H'+(w-4)+'V-4"/>'+[-1,0,1].map(k=>'<path transform="translate('+k*(w-9)+' 0)" d="M-3 -4v-3q3 -6 6 0v3"/>').join('')+'</g>'}
tower+='<path d="M-18 24Q-14 11 0 15Q14 11 18 24ZM0 15V8M-9 15V11M9 15V11"/>'
let flame='<path fill="#ffcd00" d="M0 49C-18 41 1 27 -2 15C7 24 17 40 0 49Z"/><path d="M0 49Q-5 42 1 35L3 46"/>'
let designs=[tower,'<g transform="translate(-41 32) scale(.65)">'+tower+'</g><g transform="translate(41 32) scale(.65)">'+tower+'</g>'+tower,
'<path d="M-42 79H42L34 88H-34ZM-24 78Q-42 42 -4 38Q33 32 25 78ZM-13 39L-20 23L-7 29L0 13L6 29L18 21L12 40M-28 56Q0 72 27 56M-26 65Q0 80 26 65"/><circle cx="0" cy="48" r="5"/><path d="M-49 78L-68 26M-42 78L-54 23M-69 22q-9 -8 0 -14"/>',
'<path d="M0 82Q-39 65 0 16Q39 65 0 82ZM0 82Q-42 80 -38 31Q-19 36 -15 46M0 82Q42 80 38 31Q19 36 15 46M-36 52L-59 49Q-48 90 0 82Q48 90 59 49L36 52M0 82Q-29 102 -49 88ZM0 82Q29 102 49 88Z"/>',
'<path d="M-19 50Q-51 75 -17 90H17Q51 75 19 50ZM-23 43H23V50H-23ZM-13 42Q-19 25 0 13Q19 25 13 42M-10 43Q-27 24 -46 30Q-39 42 -23 45M10 43Q27 24 46 30Q39 42 23 45M-30 62Q0 72 30 62M-30 75Q0 85 30 75"/><circle cx="0" cy="72" r="5"/>',
flame+'<path d="M-43 50H43Q34 72 6 71L10 82L25 88V92H-25V88L-10 82L-6 71Q-34 72 -43 50ZM-38 57H38M-21 86H21M-23 36L-31 29M23 36L31 29M-19 24L-23 16M19 24L23 16"/>']
return '<svg aria-hidden="true" class="qp-art" viewBox="-110 0 220 110"><rect x="-400" width="800" height="110" fill="'+bg+'"/><ellipse cy="94" rx="74" ry="4" fill="'+ink+'" opacity=".09"/><circle cy="53" r="43" fill="white" opacity=".5"/><g stroke="'+ink+'" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round" fill="'+bg+'"><path opacity=".55" d="M-91 94H91M-77 44h12m-6 -6v12M64 21h10m-5 -5v10M80 64h6m-3 -3v6M-54 18h6m-3 -3v6"/>'+designs[i]+'</g></svg>'
}

const money = value => '₹' + (value / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const make = (tag, text, cls) => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
function button(label, action, selected) {
  const b = make('button', label);
  b.type = 'button';
  if (selected !== undefined) b.setAttribute('aria-pressed', String(selected));
  b.onclick = action;
  return b;
}

export function salesLayout(desk, scope, storage) {
  const bar = desk.querySelector('[data-sale-layout]');
  if (bar) workLayout(desk, bar, bar.querySelector('[data-toggle-sales]'), scope, storage, true);
}

export function mountSales(desk) {
  const workspace = desk.querySelector('[data-selling]');
  if (!workspace || workspace.hasAttribute('data-quick')) return;
  workspace.className = 'qp';
  workspace.dataset.quick = '';
  workspace.innerHTML = '<div class="qp-header"><div><small></small></div><span></span></div><div class="qp-body"></div>';
  const body = workspace.querySelector('.qp-body');
  // The counter line and its status pill. On a laptop in the focused view they sit in the one thin strip (mockup 2026-12-19).
  const header = workspace.querySelector('.qp-header');
  const busy = () => !!workspace.querySelector('[aria-busy=true]');
  let sale, tender = 'cash', total, generation = 0, autoPrint = false;
  let expiry, selection, orderRequested = false;
  function information(title, content) {
    const box = make('details','','qp-info');
    box.append(make('summary',title),content);
    return box;
  }
  function showRight(...elements) {
    const right = body.querySelector('.qp-right');
    if (right) right.replaceChildren(...elements);
    else body.replaceChildren(...elements);
  }
  function remember(url) {
    sale = url;
    const current = new URL(location.href);
    current.hash = '';
    if (url) current.searchParams.set('sale',decodeURIComponent(url.split('/').pop()));
    else current.searchParams.delete('sale');
    history.replaceState(history.state,'',current);
  }
  function resume(id) {
    if (!id || busy() || sale) return;
    remember('/temple/counter/holds/'+encodeURIComponent(id));
    orderRequested = autoPrint = false;
    desk.querySelectorAll('details[open]').forEach(el=>el.open=false);
    tools(null);
    body.querySelector('.qp-left').inert = true;
    load(sale);
  }
  desk.addEventListener('click',e=>{
    const link=e.target.closest('a[data-hold],a[data-paid-sale]');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    resume(link.dataset.hold || link.dataset.paidSale);
  });
  desk.addEventListener('submit',e=>{
    if (!e.target.matches('[data-hold-lookup]')) return;
    e.preventDefault();
    resume(e.target.elements.hold.value.trim());
  });

  async function load(url) {
    const request = ++generation;
    body.querySelector('.qp-camera')?.remove();
    const list = body.querySelector('.qp-left');
    if (list) list.hidden = false;
    clearTimeout(expiry);
    desk.querySelector('.sales-tools').hidden=true;
    if (stripTools) stripTools.hidden = true;
    if (list) list.inert=true;
    showRight(make('p', 'Checking the counter…'));
    try {
      const res = await fetch(url, { cache: 'no-store', redirect: 'error' });
      if (!res.ok) throw Error();
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      if (request !== generation || !workspace.isConnected) return;
      if (sale) showSale(doc);
      else {
        board(doc);
        desk.dataset.counterDay=doc.querySelector('[data-counter-day]').dataset.counterDay;
        desk.querySelector('.sales-tools').replaceWith(doc.querySelector('.sales-tools'));
        strip();
      }
    } catch {
      if (request !== generation) return;
      orderRequested = false;
      autoPrint = false;
      showRight(make('p', 'Could not check the latest status. Do not take payment again. Check your sign-in and retry.'),
        button('Check again', () => load(url)),button('Back to tickets',start));
    }
  }
  function start() {
    remember(null);
    selection = null;
    orderRequested = false;
    autoPrint = false;
    tender = 'cash';
    load('/temple/counter');
  }
  function board(doc) {
    const launch = doc.querySelector('[data-sale-board]');
    if (!launch) throw Error();
    const { place, printer, cash } = launch.dataset;
    header.querySelector('small').textContent = place + ' · ' + doc.querySelector('[data-counter-day]').dataset.counterDay + ' IST';
    header.querySelector('span').toggleAttribute('data-attention',printer !== 'true' || ['Cash paused','Check till'].includes(cash));
    header.querySelector('span').textContent = cash + ' · ' + (printer === 'true' ? 'Printer assigned' : 'Printer needed');
    const forms = [...doc.querySelectorAll('[data-sale-fallback] form[data-form=hold-create]')];
    const open = f => Date.parse(f.dataset.saleEnd) > Date.now();
    const choices = forms.filter(open).sort((a,b) => a.dataset.kind.localeCompare(b.dataset.kind));
    // Three columns that fit one screen: 1 pick the ticket, 2 how many people, 3 take the money (mockup 2026-12-19).
    const left = make('div','','qp-left'), mid = make('div','','qp-mid'), right = make('div','','qp-right');
    const tools = make('div','','qp-row'), grid = make('div','','qp-grid'), search = make('input');
    search.type = 'search';
    search.placeholder = 'Search tickets';
    search.setAttribute('aria-label', search.placeholder);
    const filters = make('div','','qp-row');
    tools.append(search, filters);
    left.append(make('h3','1. Pick the ticket'), tools, grid, doc.querySelector('[data-quick-info]').content.cloneNode(true));
    body.replaceChildren(left, mid, right);
    desk.querySelector('.sales-tools').hidden = false;
    strip();
    let selected = choices.length===1 ? choices[0] : null, qty = 1, filter = 'All', typed = false; // typed: the number pad has started a number (the panel is drawn again after every key)
    const titles = ['All','Darshan','Seva'];
    function renderGrid() {
      const matching = kind => choices.filter(f => kind === 'All' || f.dataset.kind === kind.toLowerCase());
      filters.replaceChildren(...titles.map(kind => button(kind + ' · ' + matching(kind).length, () => {
        filter = kind; selected=null; summary();
        renderGrid();
      }, filter === kind)));
      grid.replaceChildren();
      for (const f of matching(filter)) {
        const d = f.dataset;
        if (!d.name.toLowerCase().includes(search.value.trim().toLowerCase())) continue;
        const card = button('', () => { selected = f; qty = 1; typed = false; renderGrid(); summary(); }, selected === f);
        // Mockup F14 (approved 2026-12-19): a plain yellow tile per ticket: name, price and day, places left. No picture.
        card.className = 'qp-card qp-tile';
        card.append(make('b', d.name), make('small', money(f.querySelector('output').dataset.unitMinor) + ' · ' + d.time + (d.photo === 'true' ? ' · photo needed' : '')),
          make('strong', d.noLimit === 'true' ? 'No limit' : d.remaining + ' places left'));
        grid.append(card);
      }
      if (!grid.childElementCount && choices.length) grid.append(make('p','No matches. Clear the search or choose All.'));
    }
    function summary() {
      right.replaceChildren(make('h3','3. Take the money'));
      mid.replaceChildren(make('h3','2. How many people?'));
      if (!selected) {
        mid.append(make('p','Choose a ticket first.'));
        right.append(make('p',choices.length ? 'Choose a ticket to see the total and payment options.' : 'No tickets available right now.'),button('Refresh tickets',start));
        return;
      }
      const d = selected.dataset;
      const rate = Number(selected.querySelector('output').dataset.unitMinor);
      total = rate * qty;
      selection = { name: d.name, time: d.time, qty, slot: d.slot, rate };
      // How many people: a number pad (mockup F14). The same limit as before: 1 to 10, and never more than the places left.
      const most = Math.min(10, Number(d.remaining) || 10);
      const count = make('div','','qp-people'), methods = make('div','','qp-row');
      const shown = make('output', String(qty), 'qp-people-count');
      shown.setAttribute('aria-live','polite');
      const keys = make('div','','qp-keys');
      keys.setAttribute('role','group'); keys.setAttribute('aria-label','Number pad');
      for (const k of ['1','2','3','4','5','6','7','8','9','C','0','⌫']) {
        // Worked out when the key is pressed, not when it is drawn: 1 then 0 makes 10 (the limit of one sale), and a first 0 changes nothing.
        const key = button(k, () => {
          let next = k === 'C' ? 1 : k === '⌫' ? Math.max(1, Math.floor(qty / 10)) : Number((typed ? String(qty) : '') + k);
          if (/\d/.test(k) && next > most) next = Number(k); // too big to continue the number: this key starts a new one
          if (k === 'C') typed = false; else if (/\d/.test(k) && next >= 1) typed = true;
          qty = Math.min(most, Math.max(1, next || 1)); summary();
        });
        if (k === 'C') key.setAttribute('aria-label','Clear'); if (k === '⌫') key.setAttribute('aria-label','Delete');
        if (/[1-9]/.test(k) && Number(k) > most) key.disabled = true;
        keys.append(key);
      }
      count.append(shown, keys, make('small', most < 10 ? 'Up to ' + most + ' (places left).' : 'Up to 10 people in one sale.'));
      mid.append(count);
      for (const label of ['Cash','UPI','Card']) methods.append(button(label, () => {
        tender = label.toLowerCase();
        summary();
      }, tender === label.toLowerCase()));
      right.append(make('strong',d.name), make('small',d.time + ' IST · ' + money(rate) + ' each'), make('b','Payment method'), methods);
      if (d.photo === 'true') right.append(make('p','Attach a receipt photo after payment to print.'));
      const blocked = tender === 'cash' && ['Cash paused','Check till'].includes(cash);
      if (blocked) {
        const help = doc.querySelector('[data-quick-cash]').content.cloneNode(true);
        const summary = help.querySelector('strong')?.textContent ?? 'Check the cash till before taking money.';
        const why = information(summary + ' How to fix this',help);
        why.open = true;
        right.append(why);
      }
      const amount = make('div','','qp-row qp-total');
      amount.append(make('b','Total payable'),make('strong',money(total)));
      const form = selected.cloneNode(true);
      form.removeAttribute('data-sale-end');
      form.className = 'qp-checkout';
      const submit = form.querySelector('button');
      const quantity = make('input');
      quantity.type = 'hidden'; quantity.name = 'quantity'; quantity.value = String(qty);
      form.querySelector('label').replaceWith(quantity);
      form.querySelector('output').remove();
      // Sankalpa details, only for an offering whose approved setting asks for them (the priest says them aloud).
      if (selected.dataset.sankalpa) sankalpaFields(form, JSON.parse(selected.dataset.sankalpa));
      submit.disabled = blocked || printer !== 'true' || !open(selected);
      submit.textContent = submit.disabled ? 'Refresh status' : 'Take payment · ' + money(total);
      if (submit.disabled) {
        const retry = button('Refresh status',start);
        retry.className = 'qp-primary';
        right.append(amount,retry);
        return;
      }
      const needsPhoto = desk.hasAttribute('data-needs-print-enrollment');
      right.append(amount,make('small', needsPhoto
        ? 'You cannot print yet. Before taking payment, ask the Staff administrator to add your photo in Users & Roles.'
        : 'Print follows confirmed payment and any required verification.', needsPhoto ? 'qp-attention' : ''),form);

    }
    search.oninput = () => { selected=null; renderGrid(); summary(); };
    renderGrid();
    summary();
    // Keep a single request key and selection while a reservation is in flight.
    body.onbeforeinput = event => { if (busy()) event.preventDefault(); };

    if (choices.length) expiry = setTimeout(() => {
      if (!busy() && !sale && workspace.isConnected) start();
    }, Math.min(...choices.map(f => Date.parse(f.dataset.saleEnd))) - Date.now() + 50);
  }

  // The fields the offering asks for, inside the sale form (names sk_*; the server checks them against the approved setting).
  function sankalpaFields(form, config) {
    const box = make('fieldset', '', 'qp-sankalpa');
    box.setAttribute('data-sankalpa-fields', '');
    box.append(make('legend', 'Sankalpa details'));
    const names = { name: 'Name for the sankalpa', gothra: 'Gothra', nakshatra: 'Nakshatra', rashi: 'Rashi' };
    for (const key of ['name', 'gothra', 'nakshatra', 'rashi']) {
      if (config[key] === 'off') continue;
      const row = make('p'); row.setAttribute('data-sankalpa-field', key);
      const label = make('label', names[key] + (config[key] === 'optional' ? ' (optional)' : '') + ' ');
      const input = make('input'); input.name = 'sk_' + key; input.maxLength = 80; input.autocomplete = 'off';
      if (config[key] === 'mandatory') { input.required = true; input.dataset.required = ''; }
      label.append(input); row.append(label);
      if (key !== 'name') {
        const unknown = make('label', ' Not known', 'qp-unknown'); const tick = make('input'); tick.type = 'checkbox'; tick.name = 'sk_' + key + '_unknown';
        tick.onchange = () => { if (tick.checked) { input.value = ''; input.required = false; } else if ('required' in input.dataset) input.required = true; input.disabled = tick.checked; };
        unknown.prepend(tick); row.append(unknown);
      }
      box.append(row);
    }
    if (config.onBehalf) { const l = make('label', ' Booked for another person'); const c = make('input'); c.type = 'checkbox'; c.name = 'sk_behalf'; l.prepend(c); box.append(make('p', '')); box.lastChild.append(l); }
    if (config.family) { const l = make('label', 'Family members who join (names, comma separated) '); const t = make('textarea'); t.name = 'sk_family'; t.rows = 2; t.maxLength = 400; l.append(t); box.append(l); }
    form.querySelector('button').before(box);
  }

  // A long notice (photo needed, printer missing) shows its first line; the full steps open under "What to do".
  function fold(notice) {
    const title = notice.querySelector(':scope > b, :scope > strong');
    if (!title || notice.textContent.length < 160) return notice;
    const box = make('details','','qp-fold');
    const head = make('summary'); head.append(make('b', title.textContent), make('span', 'What to do'));
    title.remove();
    box.append(head, notice);
    notice.dataset.folded = '';
    return box;
  }
  // The thin strip (focused view): Pending sales, Paid today and Find or reprint open the same lists in a side panel.
  // CR-2: My sales (the cashier's own totals since they opened) sits beside Paid today.
  const tabs = [['Pending sales','[data-pending-sales]'],['Paid today','[data-recent-sales]'],['My sales','[data-my-sales]'],['Find or reprint','[data-find-sale]']];
  let stripTools;
  function tools(which) {
    const panel = desk.querySelector('.sales-tools');
    desk.toggleAttribute('data-tools-open', !!which);
    if (!panel) return;
    for (const [, sel] of tabs) { const d = panel.querySelector(sel); if (d) d.open = sel === which; }
    stripTools?.querySelectorAll('button[data-tool]').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.tool === which)));
    if (which) panel.querySelector(which + ' > summary')?.focus();
  }
  function strip() {
    const bar = desk.querySelector('[data-sale-layout]'), panel = desk.querySelector('.sales-tools');
    if (!bar || !panel) return;
    if (!stripTools) {
      stripTools = make('div','','qp-strip-tools');
      bar.querySelector('[data-toggle-sales]').before(stripTools);
      // Only the focused view on a laptop uses the strip; the classic view and phones keep the counter line and sections as before.
      const wide = matchMedia('(min-width:960px)');
      const arrange = () => {
        const strip = desk.hasAttribute('data-focused') && wide.matches;
        if (strip) stripTools.before(header); else workspace.prepend(header);
        stripTools.classList.toggle('qp-strip-off', !strip);
        if (!strip) tools(null);
        fit();
      };
      new MutationObserver(arrange).observe(desk, { attributes: true, attributeFilter: ['data-focused'] });
      wide.addEventListener('change', arrange);
      arrange();
    }
    if (!panel.querySelector('.qp-tools-head')) {
      const head = make('div','','qp-tools-head');
      const close = button('Close', () => tools(null));
      close.dataset.toolsClose = '';
      head.append(make('b','Your sales at this counter'), close);
      panel.prepend(head);
    }
    stripTools.hidden = panel.hidden;
    stripTools.replaceChildren(...tabs.map(([label, sel]) => {
      const d = panel.querySelector(sel);
      if (!d) return '';
      const n = sel === '[data-pending-sales]' ? (d.querySelector('summary').textContent.match(/\((\d+)\)/)?.[1] ?? '0')
        : sel === '[data-recent-sales]' ? String(d.querySelectorAll('li').length) : sel === '[data-my-sales]' ? (d.dataset.total ?? '') : '';
      const b = button(label, () => tools(desk.hasAttribute('data-tools-open') && b.getAttribute('aria-expanded') === 'true' ? null : sel));
      b.dataset.tool = sel; b.setAttribute('aria-expanded', 'false');
      if (n) b.append(make('span', n, 'qp-count'));
      return b;
    }));
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && desk.hasAttribute('data-tools-open')) tools(null); });
  document.addEventListener('click', e => {
    if (!desk.hasAttribute('data-tools-open') || !e.target.isConnected) return;
    if (e.target.closest('.sales-tools, .qp-strip-tools, dialog')) return;
    tools(null);
  });
  // The page fills the window below the top bar; nothing below it, so the cashier never scrolls the page.
  const fit = () => {
    desk.style.setProperty('--qp-top', Math.max(0, Math.round(workspace.getBoundingClientRect().top + scrollY)) + 'px');
    desk.style.setProperty('--qp-panel-top', Math.round(document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 60) + 'px');
  };
  addEventListener('resize', fit);

  // The existing step-up handler owns the live stream and challenge. Removing the
  // camera panel cancels the stream, including a late permission response.
  function camera(verify, stage) {
    const panel = make('div','','qp-camera');
    const back = button('Cancel camera', () => load(sale));
    const left = body.querySelector('.qp-left');
    const open = button('Verify face to print', () => {
      left.hidden = true;
      body.prepend(panel);
      open.hidden = true;
      verify.querySelector('[data-step-up-start]').click();
    });
    open.className = 'qp-primary';
    verify.querySelector('p')?.remove();
    const error = verify.querySelector('[data-step-up-error]');
    new MutationObserver(() => {
      if (error.textContent) verify.querySelector('[data-step-up-start]').textContent = 'Try camera again';
    }).observe(error, {childList:true});
    panel.append(make('h3','Cashier verification'),verify,back);
    stage.append(make('p','Verify your face here before printing.'),open);
  }

  function showSale(doc) {
    const page = doc.querySelector('[data-page-body]'), split = page?.querySelector('.split');
    if (!split?.querySelector('[data-hold-status]')) throw Error();
    const info=split.dataset;
    total=Number(info.total);
    selection={name:info.saleName, time:info.saleTime, qty:Number(info.quantity),rate:Number(info.unit)};
    tender=split.querySelector('[data-order-tender]')?.dataset.orderTender || tender;
    desk.querySelector('.sales-tools').hidden=true;
    if (stripTools) stripTools.hidden = true;
    const payment = split.querySelector('[data-form=order-create]');
    const print = split.querySelector('[data-form=ticket-print]');
    const receipt = split.querySelector('[data-receipt]');
    const job = split.querySelector('[data-print-job]');
    const paid = split.querySelector('[data-order-status=paid]');
    const complete = split.querySelector('[data-sale-complete]');
    const breakdown = make('div','','qp-row qp-total');
    breakdown.append(make('b',receipt ? 'Paid' : 'Total payable'),make('strong',money(total)));
    const stage = make('div','','qp-stage');
    const refreshButton = button('Refresh status', () => load(sale));
    const saleDetails = information('Sale details',split.querySelector('dl'));
    const history = split.querySelector('.sale-reference');
    if (history) {
      const reference = history.querySelector('code');
      if (reference) saleDetails.append(make('p','Sale reference'),reference);
      if (history.querySelector('.payment-events')) saleDetails.append(history);
    }
    if (receipt) {
      saleDetails.append(receipt);
      stage.append(make('small','Receipt · ' + receipt.querySelector('[data-receipt-number]').textContent));
      const output = split.querySelector('#ticket-output');
      // Test printer (this laptop has no thermal printer): "Printed" means the test printer accepted the job. The tickets open as a page that the
      // cashier prints on any printer attached to this computer (Print, or Save as PDF), so printing can be tried without special hardware.
      const testOutput = () => {
        const link = split.querySelector('a[data-test-printer-output]') ?? stage.querySelector('a[data-test-printer-output]');
        if (!link) return null;
        const open = make('a','Open tickets to print');
        open.href = link.getAttribute('href'); open.target = '_blank'; open.rel = 'noopener'; open.className = 'qp-primary';
        open.dataset.openTickets = '';
        return [make('small','Test printer: no paper comes out by itself. Open the tickets, then press ⌘P (Ctrl+P) to print on this computer’s printer, or save as PDF.'),open];
      };
      if (complete) {
        stage.append(make('strong','✓ All tickets printed'),make('p','Give the tickets to the visitor.'));
        const tickets = testOutput();
        if (tickets) stage.append(...tickets);
        const review=make('a','Review receipt or request a reprint');
        review.href=sale;
        stage.append(review);
        const next = button('Next visitor →',start);
        next.className = 'qp-primary';
        stage.append(next);
      } else {
        const image = output.querySelector('[data-receipt-image][data-image-state=missing]');
        const blocked = output.querySelector('[data-print-blocked]');
        const verify = output.querySelector('[data-step-up]');
        const jobs = output.querySelector('.print-jobs');
        stage.append(make('strong','Payment received · Do not take payment again.'));
        if (job?.dataset.printJobStatus==='failed_no_paper') stage.append(make('p','Load paper, then retry printing the same tickets.'));
        if (image) stage.append(image);
        else if (blocked) stage.append(fold(blocked));
        else if (print) stage.append(print);
        else if (verify?.dataset.stepUpState === 'required' && (!job || job.dataset.printJobStatus === 'failed_no_paper')) camera(verify,stage);
        if (jobs) stage.append(jobs);
        const tickets = testOutput();
        if (tickets) stage.append(...tickets);
        if (!output.querySelector('[data-printing]')) stage.append(make('p','Payment received. Ask the Ticketing Supervisor to check printer access.'));
        stage.append(refreshButton);
      }
      saleDetails.append(output);
    } else if (payment) {
      payment.elements.tender.value = tender;
      syncCash(payment);
      payment.querySelector('button').textContent = 'Continue to payment · ' + money(total);
      stage.append(make('p','Review the reserved amount and payment method.'), payment);
    } else {
      const simulate = split.querySelector('[data-form=simulate-captured]');
      const cashPay = split.querySelector('[data-cash-pay]');
      // UPI: show the temple's own QR (or the step to create it) in place of the generic payment simulator.
      const upi = split.querySelector('[data-upi-pay]');
      const upiShown = upi && (tender === 'upi' || upi.dataset.upiPay === 'open');
      if (upiShown) {
        upi.querySelector('h3')?.replaceWith(make('strong',upi.querySelector('h3').textContent));
        stage.append(upi);
        if (simulate) saleDetails.append(simulate,split.querySelector('[data-form=simulate-failed]'));
        if (upi.dataset.upiPay !== 'not_set_up') stage.append(refreshButton);
      } else if (cashPay) {
        // Cash: no test payment. The cashier counts the money and presses Received.
        cashPay.querySelector('h3')?.replaceWith(make('strong','Take cash · ' + money(total)));
        const received = cashPay.querySelector('button[type=submit]');
        if (received) received.className = 'qp-primary';
        stage.append(cashPay,refreshButton);
      } else {
        stage.append(make('strong',page.querySelector('.work-guide strong')?.textContent || 'Check payment status'));
        if (simulate) {
          stage.append(make('small','Test payment only · no real funds'),simulate);
          saleDetails.append(split.querySelector('[data-form=simulate-failed]'));
        } else stage.append(make('p','Check payment status before taking money again.'));
        stage.append(refreshButton);
      }
    }
    if (!complete) {
      if (receipt) stage.append(make('small','Keep the sale reference in Sale details to return to this receipt.'));
      stage.append(button('Back to tickets',start));
    }
    if (receipt && !complete) {
      const details=make('a','Review receipt');
      details.href=sale;
      saleDetails.append(details);
    }
    // The number of people is fixed once the sale is made: column 2 shows it, greyed.
    const mid = body.querySelector('.qp-mid');
    if (mid) { mid.replaceChildren(make('h3','2. How many people?'), make('output', String(selection.qty), 'qp-people-count')); mid.inert = true; }
    showRight(make('h3',receipt ? 'Tickets' : 'Payment'),make('strong',selection.name),
      make('small',selection.time + ' IST · ' + selection.qty + ' × ' + money(selection.rate) + ' · ' + tender.toUpperCase()),
      breakdown,stage,saleDetails);
    body.querySelector('.qp-right').scrollTop = 0;
    const create = orderRequested && payment && !syncCash(payment);
    orderRequested = false;
    if (create) { payment.requestSubmit(); return; }
    // Never simulate payment automatically. Only dispatch a fresh original after an explicit payment/verification
    // action, with a single assigned printer and no prior job. Manual refresh cannot replay a print.
    const send = autoPrint && paid && print && !job && print.querySelector('input[type=hidden][name=printer]');
    autoPrint = false;
    if (send) print.requestSubmit();
  }
  workspace.addEventListener('click', event => {
    if (busy()) { event.preventDefault(); event.stopPropagation(); }
  },true);
  workspace.addEventListener('change',event => {
    if (event.target.name === 'tender') tender = event.target.value;
  });
  workspace.addEventListener('qp-result', event => {
    const result = event.detail;
    if (result?.hold?.id) {
      remember(result.drawerUrl);
      body.querySelector('.qp-left').inert = true;
      orderRequested = !result.replayed && result.hold.totalMinor === total &&
        result.hold.slotId === selection.slot && result.hold.quantity === selection.qty;
      selection.rate = result.hold.unitAmountMinor;
      total = result.hold.totalMinor;
    }
    autoPrint = !result || ['cash-received','simulate-captured','order-create','upi-check','upi-simulate'].includes(event.target.dataset.form);
    if (sale) load(sale);
  });
  board(document);
  salesLayout(desk, document.querySelector('meta[name="work-scope"]')?.content, () => sessionStorage);
  desk.querySelector('[data-sale-fallback]').hidden = true;
  fit();
  if (location.hash==='#active-holds') tools('[data-pending-sales]');
  const previous=new URL(location.href).searchParams.get('sale');
  if (previous) resume(previous);
}
