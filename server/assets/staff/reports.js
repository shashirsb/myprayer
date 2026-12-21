// Reports & Analytics form (src/reports-pages.ts): show only the chosen module's transaction types, and fill the period from the quick buttons.
// Without this script every module's types are shown and the server keeps only those of the chosen module.
const form = document.querySelector('[data-report-form]');
if (form) {
  const select = form.querySelector('[data-report-module]');
  const sync = () => {
    for (const group of form.querySelectorAll('[data-report-types]')) {
      const show = (select.value === 'all' && group.dataset.direction === 'in') || (select.value === 'all-out' && group.dataset.direction === 'out') || group.dataset.reportTypes === select.value;
      group.hidden = !show;
      if (!show) for (const box of group.querySelectorAll('input[type=checkbox]')) box.checked = false;
    }
  };
  select?.addEventListener('change', sync);
  for (const button of form.querySelectorAll('[data-report-period]')) {
    button.addEventListener('click', () => {
      const [from, to] = button.dataset.reportPeriod.split('|');
      form.elements.from.value = from;
      form.elements.to.value = to;
    });
  }
}

// Every transaction: the whole row opens its details in the right drawer (the receipt number is the real link, for keyboard and for no-script),
// and the drawer's Print button prints one A4 page made from the transaction's own sheet.
document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const row = event.target.closest('tr[data-txn-row]');
  if (row && !event.target.closest('a, button, input, select, label, summary')) { row.querySelector('a[data-txn-open]')?.click(); return; }
  const print = event.target.closest('[data-txn-print], [data-report-print]');
  if (!print) return;
  const sheet = print.dataset.reportPrint !== undefined ? document.querySelector(`[data-report-sheet="${CSS.escape(print.dataset.reportPrint)}"]`) : print.closest('[data-txn-drawer]')?.querySelector('[data-txn-sheet]');
  if (!sheet) return;
  document.getElementById('txn-print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'txn-print-root';
  root.setAttribute('data-txn-print-root', sheet.dataset.txnSheet ?? '');
  root.className = sheet.dataset.txnPage ?? '';
  root.innerHTML = sheet.outerHTML;
  document.body.append(root);
  document.body.classList.add('printing-txn');
  const done = () => { root.remove(); document.body.classList.remove('printing-txn'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
});
