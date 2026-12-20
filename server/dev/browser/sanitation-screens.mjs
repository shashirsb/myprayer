// The screens photographed per role (who is a key of the sessions file written by dev/browser/sanitation-preview.ts).
export const screens = ({ ids }) => {
  const a = '/temple/sanitation', at = (kind, id) => a + '/' + kind + '/' + ids[id], m = '/ministry/sanitation';
  return [
    ['administrator', '01-today', a], ['administrator', '02-rounds', a + '/rounds'], ['administrator', '03-fixes', a + '/actions'], ['administrator', '04-areas', a + '/areas'],
    ['administrator', '05-checklists', a + '/checklists'], ['administrator', '06-schedule', a + '/schedule'], ['administrator', '07-contractors', a + '/contracts'], ['administrator', '08-supplies', a + '/stock'],
    ['administrator', '09-round', at('rounds', 'rSub')], ['administrator', '10-fix', at('actions', 'fixCritical')], ['administrator', '11-area', at('areas', 'toiletArea')], ['administrator', '12-report', a + '/report'],
    ['finalOfficer', '01-today', a], ['finalOfficer', '02-decisions', a + '/decisions'], ['finalOfficer', '03-checklist', at('checklists', 'waiting')], ['finalOfficer', '04-engagement', at('contracts', 'draftedContract')], ['finalOfficer', '05-invoice', at('invoices', 'inv3')],
    ['approver', '01-today', a], ['approver', '02-decisions', a + '/decisions'], ['approver', '03-checklist', at('checklists', 'waiting')], ['approver', '04-engagement', at('contracts', 'draftedContract')],
    ['supervisor', '01-today', a], ['supervisor', '02-rounds', a + '/rounds'], ['inspector', '01-today', a], ['inspector', '02-round', at('rounds', 'rSub')],
    ['cleaner', '01-my-work', a], ['cleaner', '02-round', at('rounds', 'rFree')], ['crew', '01-my-work', a],
    ['accountant', '01-payments', a], ['accountant', '02-contractors', a + '/contracts'], ['accountant', '03-invoice', at('invoices', 'inv4')],
    ['financeApprover', '01-payments', a], ['financeApprover', '02-invoice', at('invoices', 'inv3')], ['storekeeper', '01-supplies', a], ['storekeeper', '02-stock', a + '/stock'],
    ['ministry1', '01-ministry', m], ['ministry1', '02-rules', m + '/rules'], ['state', '01-ministry', m],
  ];
};
