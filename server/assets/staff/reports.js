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
